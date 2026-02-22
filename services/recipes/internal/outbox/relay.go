package outbox

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/libs/go/service/outbox"
	recipesv1 "github.com/nnc/family-manager/sdk/go/recipes/v1"
	"github.com/nnc/family-manager/services/recipes/db"
)

const MaxPoisonAttempts = 5

type Publisher = outbox.Publisher

type Relay = outbox.Relay

type Tx interface {
	InTx(context.Context, func(db.Querier) error) error
}

var registry = outbox.Registry{
	events.SubjectRecipesRecipeCreated: func() proto.Message { return &recipesv1.RecipeCreatedEvent{} },
	events.SubjectRecipesRecipeUpdated: func() proto.Message { return &recipesv1.RecipeUpdatedEvent{} },
	events.SubjectRecipesRecipeDeleted: func() proto.Message { return &recipesv1.RecipeDeletedEvent{} },
	events.SubjectRecipesMealPlanned:   func() proto.Message { return &recipesv1.MealPlannedEvent{} },
}

func recipesLogs() outbox.Logs {
	logs := outbox.ServiceLogs("recipes")
	logs.IDKey = "event_id"
	logs.RelayFailed = "recipes outbox relay failed"
	logs.DeadLettered = "recipe event dead-lettered"
	logs.PublishFailed = "recipe event publish failed"
	return logs
}

func New(tx Tx, bus Publisher, log *slog.Logger) *Relay {
	logs := recipesLogs()
	return outbox.New(outbox.Options{
		Service:           "recipes",
		Tx:                txStore{tx: tx},
		Publisher:         bus,
		Registry:          registry,
		Codec:             outbox.JSON,
		Worker:            rpc.WorkerRecipesOutbox,
		Log:               log,
		Logs:              &logs,
		Batch:             1,
		Interval:          time.Second,
		MaxPoisonAttempts: MaxPoisonAttempts,
		UnsupportedSubject: func(subject events.Subject) error {
			return fmt.Errorf("unknown recipes event subject %q", subject)
		},
		DecodeError: func(subject events.Subject, err error) error {
			return fmt.Errorf("decode recipes event %q: %w", subject, err)
		},
	})
}

type txStore struct{ tx Tx }

func (s txStore) InTx(ctx context.Context, fn func(outbox.Store) error) error {
	return s.tx.InTx(ctx, func(q db.Querier) error { return fn(rowStore{q: q}) })
}

type rowStore struct{ q db.Querier }

func (s rowStore) Claim(ctx context.Context, _ int, _ time.Duration) ([]outbox.Row, error) {
	row, err := s.q.ClaimRecipeEvent(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("claim recipe event: %w", err)
	}
	return []outbox.Row{{
		ID:          pgconv.UUIDString(row.ID),
		Subject:     row.Subject,
		Payload:     row.Payload,
		Attempts:    int64(row.Attempts),
		TraceParent: row.TraceParent,
	}}, nil
}

func (s rowStore) MarkPublished(ctx context.Context, id string) error {
	uid, err := pgconv.UUID(id)
	if err != nil {
		return fmt.Errorf("mark recipe event published: %w", err)
	}
	if err := s.q.MarkRecipeEventPublished(ctx, uid); err != nil {
		return fmt.Errorf("mark recipe event published: %w", err)
	}
	return nil
}

func (s rowStore) RecordFailure(ctx context.Context, id string, cause error, _ time.Duration) error {
	uid, err := pgconv.UUID(id)
	if err != nil {
		return fmt.Errorf("record recipe event failure after %w: %w", cause, err)
	}
	if err := s.q.RecordRecipeEventFailure(ctx, db.RecordRecipeEventFailureParams{
		ID: uid, LastError: cause.Error(),
	}); err != nil {
		return fmt.Errorf("record recipe event failure after %w: %w", cause, err)
	}
	return nil
}

func (s rowStore) DeadLetter(ctx context.Context, id string, lastError string) error {
	uid, err := pgconv.UUID(id)
	if err != nil {
		return fmt.Errorf("dead-letter recipe event: %w", err)
	}
	if err := s.q.DeadLetterRecipeEvent(ctx, db.DeadLetterRecipeEventParams{
		ID: uid, LastError: lastError,
	}); err != nil {
		return fmt.Errorf("dead-letter recipe event: %w", err)
	}
	return nil
}
