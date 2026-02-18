package outbox

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/rpc"
	recipesv1 "github.com/nnc/family-manager/sdk/go/recipes/v1"
	"github.com/nnc/family-manager/services/recipes/db"
	"github.com/nnc/family-manager/services/recipes/internal/store"
)

const (
	MaxPoisonAttempts = 5
	publishTimeout    = 10 * time.Second
)

type Publisher interface {
	PublishWithID(context.Context, events.Subject, string, proto.Message) error
}

type Relay struct {
	tx interface {
		InTx(context.Context, func(db.Querier) error) error
	}
	bus      Publisher
	log      *slog.Logger
	interval time.Duration
}

func New(tx *store.Pool, bus Publisher, log *slog.Logger) *Relay {
	return &Relay{tx: tx, bus: bus, log: log, interval: time.Second}
}

var errCorruptPayload = errors.New("corrupt payload")

func (r *Relay) Run(ctx context.Context) {
	ticker := time.NewTicker(r.interval)
	defer ticker.Stop()
	for {
		worked, err := r.ProcessOne(ctx)
		if err != nil {
			r.log.ErrorContext(ctx, "recipes outbox relay failed", slog.String("error", err.Error()))
		}
		if worked && err == nil && ctx.Err() == nil {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (r *Relay) Drain(ctx context.Context) error {
	for {
		worked, err := r.ProcessOne(ctx)
		if err != nil {
			return err
		}
		if !worked {
			return nil
		}
	}
}

func (r *Relay) ProcessOne(ctx context.Context) (bool, error) {
	worked, published := false, false
	started := time.Now()
	err := r.tx.InTx(ctx, func(q db.Querier) error {
		row, err := q.ClaimRecipeEvent(ctx)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return fmt.Errorf("claim recipe event: %w", err)
		}
		worked = true
		msg, err := eventMessage(events.Subject(row.Subject), row.Payload)
		if errors.Is(err, errCorruptPayload) && int64(row.Attempts)+1 >= MaxPoisonAttempts {
			if updateErr := q.DeadLetterRecipeEvent(ctx, db.DeadLetterRecipeEventParams{
				ID: row.ID, LastError: "dead-lettered: " + err.Error(),
			}); updateErr != nil {
				return fmt.Errorf("dead-letter recipe event: %w", updateErr)
			}
			r.log.ErrorContext(ctx, "recipe event dead-lettered",
				slog.String("event_id", pgconv.UUIDString(row.ID)),
				slog.String("subject", row.Subject), slog.String("error", err.Error()))
			return nil
		}
		if err == nil {
			publishCtx, cancel := context.WithTimeout(events.WithTraceParent(ctx, row.TraceParent), publishTimeout)
			err = r.bus.PublishWithID(publishCtx, events.Subject(row.Subject), pgconv.UUIDString(row.ID), msg)
			cancel()
		}
		if err != nil {
			if updateErr := q.RecordRecipeEventFailure(ctx, db.RecordRecipeEventFailureParams{
				ID: row.ID, LastError: err.Error(),
			}); updateErr != nil {
				return fmt.Errorf("record recipe event failure after %w: %w", err, updateErr)
			}
			r.log.WarnContext(ctx, "recipe event publish failed",
				slog.String("event_id", pgconv.UUIDString(row.ID)),
				slog.String("subject", row.Subject), slog.String("error", err.Error()))
			return nil
		}
		if err := q.MarkRecipeEventPublished(ctx, row.ID); err != nil {
			return fmt.Errorf("mark recipe event published: %w", err)
		}
		published = true
		return nil
	})
	observeRelay(ctx, started, worked, published, err)
	if err != nil {
		return worked, err
	}
	return worked, nil
}

func observeRelay(ctx context.Context, started time.Time, worked, published bool, err error) {
	if ctx.Err() != nil || (!worked && err == nil) {
		return
	}
	succeeded, failed := 0, 0
	switch {
	case worked && published && err == nil:
		succeeded = 1
	case worked:
		failed = 1
	}
	rpc.ObserveBatch(rpc.WorkerRecipesOutbox, started, succeeded, failed, err)
}

func eventMessage(subject events.Subject, payload []byte) (proto.Message, error) {
	var msg proto.Message
	switch subject {
	case events.SubjectRecipesRecipeCreated:
		msg = &recipesv1.RecipeCreatedEvent{}
	case events.SubjectRecipesRecipeUpdated:
		msg = &recipesv1.RecipeUpdatedEvent{}
	case events.SubjectRecipesRecipeDeleted:
		msg = &recipesv1.RecipeDeletedEvent{}
	case events.SubjectRecipesMealPlanned:
		msg = &recipesv1.MealPlannedEvent{}
	default:
		return nil, fmt.Errorf("unknown recipes event subject %q", subject)
	}
	if err := protojson.Unmarshal(payload, msg); err != nil {
		lenient := protojson.UnmarshalOptions{DiscardUnknown: true}
		if lenient.Unmarshal(payload, msg.ProtoReflect().New().Interface()) != nil {
			err = fmt.Errorf("%w: %w", errCorruptPayload, err)
		}
		return nil, fmt.Errorf("decode recipes event %q: %w", subject, err)
	}
	return msg, nil
}
