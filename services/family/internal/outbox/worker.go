package outbox

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/family/db"
	"google.golang.org/protobuf/proto"
)

const MaxPoisonAttempts = 5

type Store interface {
	DeadLetterFamilyOutbox(context.Context, db.DeadLetterFamilyOutboxParams) (int64, error)
	ClaimFamilyOutboxEvents(context.Context, db.ClaimFamilyOutboxEventsParams) ([]db.FamilyEventOutbox, error)
	MarkFamilyOutboxPublished(context.Context, pgtype.UUID) (int64, error)
	RecordFamilyOutboxFailure(context.Context, db.RecordFamilyOutboxFailureParams) (int64, error)
}

type Publisher interface {
	PublishWithID(context.Context, events.Subject, string, proto.Message) error
}

type Worker struct {
	store     Store
	publisher Publisher
	log       *slog.Logger
	interval  time.Duration
	lease     time.Duration
	timeout   time.Duration
}

func New(store Store, publisher Publisher, log *slog.Logger) *Worker {
	if log == nil {
		log = slog.Default()
	}
	return &Worker{
		store:     store,
		publisher: publisher,
		log:       log,
		interval:  time.Second,
		lease:     time.Minute,
		timeout:   10 * time.Second,
	}
}

func (w *Worker) Run(ctx context.Context) {
	ticker := time.NewTicker(w.interval)
	defer ticker.Stop()
	for {
		if ctx.Err() != nil {
			return
		}
		w.drain(ctx)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

var errCorruptPayload = errors.New("corrupt payload")

func (w *Worker) drain(ctx context.Context) {
	for ctx.Err() == nil {
		rows, err := w.store.ClaimFamilyOutboxEvents(ctx, db.ClaimFamilyOutboxEventsParams{
			Limit: 50, LeaseFor: pgtype.Interval{Microseconds: w.lease.Microseconds(), Valid: true},
		})
		if err != nil {
			if ctx.Err() == nil {
				w.log.WarnContext(ctx, "family outbox claim failed", slog.String("error", err.Error()))
			}
			return
		}
		if len(rows) == 0 {
			return
		}
		for _, row := range rows {
			if ctx.Err() != nil {
				return
			}
			w.deliver(ctx, row)
		}
	}
}

func (w *Worker) deliver(ctx context.Context, row db.FamilyEventOutbox) {
	msg, err := decode(events.Subject(row.Subject), row.Payload)
	if errors.Is(err, errCorruptPayload) && row.Attempts+1 >= MaxPoisonAttempts {
		lastError := "dead-lettered: " + err.Error()
		if _, saveErr := w.store.DeadLetterFamilyOutbox(ctx, db.DeadLetterFamilyOutboxParams{
			ID: row.ID, LastError: &lastError,
		}); saveErr != nil {
			w.log.ErrorContext(ctx, "family outbox dead-letter failed", slog.String("id", uuidString(row.ID)),
				slog.String("error", saveErr.Error()))
			return
		}
		w.log.ErrorContext(ctx, "family outbox row dead-lettered", slog.String("id", uuidString(row.ID)),
			slog.String("subject", row.Subject), slog.String("error", err.Error()))
		return
	}
	if err == nil && w.publisher == nil {
		err = fmt.Errorf("family outbox: event bus unavailable")
	}
	if err == nil {
		publishCtx, cancel := context.WithTimeout(ctx, w.timeout)
		err = w.publisher.PublishWithID(publishCtx, events.Subject(row.Subject), uuidString(row.ID), msg)
		cancel()
	}
	if err != nil {
		delay := retryDelay(row.Attempts)
		lastError := err.Error()
		if _, saveErr := w.store.RecordFamilyOutboxFailure(ctx, db.RecordFamilyOutboxFailureParams{
			ID: row.ID, LastError: &lastError,
			RetryAfter: pgtype.Interval{Microseconds: delay.Microseconds(), Valid: true},
		}); saveErr != nil {
			w.log.ErrorContext(ctx, "family outbox retry state failed", slog.String("id", uuidString(row.ID)),
				slog.String("error", saveErr.Error()))
		}
		w.log.WarnContext(ctx, "family outbox publish failed", slog.String("id", uuidString(row.ID)),
			slog.String("subject", row.Subject), slog.String("error", err.Error()))
		return
	}
	if _, err := w.store.MarkFamilyOutboxPublished(ctx, row.ID); err != nil {
		w.log.WarnContext(ctx, "family outbox ack persistence failed", slog.String("id", uuidString(row.ID)),
			slog.String("error", err.Error()))
	}
}

func retryDelay(attempts int64) time.Duration {
	d := time.Second
	for i := int64(0); i < attempts && d < 5*time.Minute; i++ {
		d *= 2
	}
	if d > 5*time.Minute {
		return 5 * time.Minute
	}
	return d
}

func decode(subject events.Subject, payload []byte) (proto.Message, error) {
	var msg proto.Message
	switch subject {
	case events.SubjectFamilyMemberInvited:
		msg = &familyv1.MemberInvitedEvent{}
	case events.SubjectFamilyMemberJoined:
		msg = &familyv1.MemberJoinedEvent{}
	case events.SubjectFamilyMemberRemoved:
		msg = &familyv1.MemberRemovedEvent{}
	default:
		return nil, fmt.Errorf("family outbox: unsupported subject %q", subject)
	}
	if err := proto.Unmarshal(payload, msg); err != nil {
		return nil, fmt.Errorf("family outbox: decode %s: %w: %w", subject, errCorruptPayload, err)
	}
	return msg, nil
}

func uuidString(id pgtype.UUID) string {
	return pgconv.UUIDString(id)
}
