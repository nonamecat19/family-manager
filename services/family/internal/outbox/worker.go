package outbox

import (
	"context"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/libs/go/service/outbox"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/family/db"
)

const MaxPoisonAttempts = outbox.DefaultMaxPoisonAttempts

type Store interface {
	DeadLetterFamilyOutbox(context.Context, db.DeadLetterFamilyOutboxParams) (int64, error)
	ClaimFamilyOutboxEvents(context.Context, db.ClaimFamilyOutboxEventsParams) ([]db.FamilyEventOutbox, error)
	MarkFamilyOutboxPublished(context.Context, pgtype.UUID) (int64, error)
	RecordFamilyOutboxFailure(context.Context, db.RecordFamilyOutboxFailureParams) (int64, error)
}

type Publisher interface {
	PublishWithID(context.Context, events.Subject, string, proto.Message) error
}

var registry = outbox.Registry{
	events.SubjectFamilyMemberInvited: func() proto.Message { return &familyv1.MemberInvitedEvent{} },
	events.SubjectFamilyMemberJoined:  func() proto.Message { return &familyv1.MemberJoinedEvent{} },
	events.SubjectFamilyMemberRemoved: func() proto.Message { return &familyv1.MemberRemovedEvent{} },
}

type Worker struct {
	store     Store
	publisher Publisher
	log       *slog.Logger
}

func New(store Store, publisher Publisher, log *slog.Logger) *Worker {
	if log == nil {
		log = slog.Default()
	}
	return &Worker{store: store, publisher: publisher, log: log}
}

func (w *Worker) Run(ctx context.Context) {
	w.relay(adapter{w.store}).Run(ctx)
}

func (w *Worker) relay(store outbox.Store) *outbox.Relay {
	return outbox.New(outbox.Options{
		Service:   "family",
		Store:     store,
		Publisher: w.publisher,
		Registry:  registry,
		Codec:     outbox.Binary,
		Batch:     50,
		Worker:    rpc.WorkerFamilyOutbox,
		Log:       w.log,
	})
}

type adapter struct{ q Store }

func (a adapter) Claim(ctx context.Context, limit int, lease time.Duration) ([]outbox.Row, error) {
	rows, err := a.q.ClaimFamilyOutboxEvents(ctx, db.ClaimFamilyOutboxEventsParams{
		Limit:    int32(limit),
		LeaseFor: pgtype.Interval{Microseconds: lease.Microseconds(), Valid: true},
	})
	if err != nil {
		return nil, err
	}
	out := make([]outbox.Row, len(rows))
	for i, row := range rows {
		out[i] = toRow(row)
	}
	return out, nil
}

func toRow(row db.FamilyEventOutbox) outbox.Row {
	r := outbox.Row{
		ID:          pgconv.UUIDString(row.ID),
		Subject:     row.Subject,
		Payload:     row.Payload,
		Attempts:    row.Attempts,
		TraceParent: row.TraceParent,
	}
	if row.CreatedAt.Valid {
		r.CreatedAt = row.CreatedAt.Time
	}
	return r
}

func (a adapter) MarkPublished(ctx context.Context, id string) error {
	uid, err := pgconv.UUID(id)
	if err != nil {
		return err
	}
	_, err = a.q.MarkFamilyOutboxPublished(ctx, uid)
	return err
}

func (a adapter) RecordFailure(ctx context.Context, id string, cause error, retryAfter time.Duration) error {
	uid, err := pgconv.UUID(id)
	if err != nil {
		return err
	}
	lastError := cause.Error()
	_, err = a.q.RecordFamilyOutboxFailure(ctx, db.RecordFamilyOutboxFailureParams{
		ID:         uid,
		LastError:  &lastError,
		RetryAfter: pgtype.Interval{Microseconds: retryAfter.Microseconds(), Valid: true},
	})
	return err
}

func (a adapter) DeadLetter(ctx context.Context, id string, lastError string) error {
	uid, err := pgconv.UUID(id)
	if err != nil {
		return err
	}
	_, err = a.q.DeadLetterFamilyOutbox(ctx, db.DeadLetterFamilyOutboxParams{ID: uid, LastError: &lastError})
	return err
}
