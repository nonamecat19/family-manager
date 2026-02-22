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
	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
	"github.com/nnc/family-manager/services/finance/db"
)

const MaxPoisonAttempts = outbox.DefaultMaxPoisonAttempts

type Store interface {
	DeadLetterFinanceOutbox(context.Context, db.DeadLetterFinanceOutboxParams) (int64, error)
	ClaimFinanceOutboxEvents(context.Context, db.ClaimFinanceOutboxEventsParams) ([]db.FinanceEventOutbox, error)
	MarkFinanceOutboxPublished(context.Context, pgtype.UUID) (int64, error)
	RecordFinanceOutboxFailure(context.Context, db.RecordFinanceOutboxFailureParams) (int64, error)
}

type Publisher = outbox.Publisher

var registry = outbox.Registry{
	events.SubjectFinanceTransactionCreated:        func() proto.Message { return &financev1.TransactionCreatedEvent{} },
	events.SubjectFinanceTransactionUpdated:        func() proto.Message { return &financev1.TransactionUpdatedEvent{} },
	events.SubjectFinanceTransactionDeleted:        func() proto.Message { return &financev1.TransactionDeletedEvent{} },
	events.SubjectFinanceTransferCreated:           func() proto.Message { return &financev1.TransferCreatedEvent{} },
	events.SubjectFinanceAccountCreated:            func() proto.Message { return &financev1.AccountCreatedEvent{} },
	events.SubjectFinanceAccountUpdated:            func() proto.Message { return &financev1.AccountUpdatedEvent{} },
	events.SubjectFinanceBudgetCreated:             func() proto.Message { return &financev1.BudgetCreatedEvent{} },
	events.SubjectFinanceBudgetUpdated:             func() proto.Message { return &financev1.BudgetUpdatedEvent{} },
	events.SubjectFinanceBudgetExceeded:            func() proto.Message { return &financev1.BudgetExceededEvent{} },
	events.SubjectFinanceBudgetRecovered:           func() proto.Message { return &financev1.BudgetRecoveredEvent{} },
	events.SubjectFinanceTemplateUsed:              func() proto.Message { return &financev1.TemplateUsedEvent{} },
	events.SubjectFinanceRecurringPosted:           func() proto.Message { return &financev1.RecurringPostedEvent{} },
	events.Subject("finance.installment.paid_off"): func() proto.Message { return &financev1.InstallmentPaidOffEvent{} },
	events.Subject("finance.subscription.posted"):  func() proto.Message { return &financev1.SubscriptionPostedEvent{} },
	events.Subject("finance.subscription.skipped"): func() proto.Message { return &financev1.SubscriptionSkippedEvent{} },
}

type Worker struct {
	relay   *outbox.Relay
	lease   time.Duration
	timeout time.Duration
}

func New(store Store, publisher Publisher, log *slog.Logger) *Worker {
	w := &Worker{lease: time.Minute, timeout: 10 * time.Second}
	w.relay = outbox.New(outbox.Options{
		Service:        "finance",
		Store:          rows{store},
		Publisher:      publisher,
		Registry:       registry,
		Codec:          outbox.JSON,
		Worker:         rpc.WorkerFinanceOutbox,
		Log:            log,
		Batch:          1,
		Lease:          w.lease,
		PublishTimeout: w.timeout,
		PersistTimeout: w.timeout,
	})
	return w
}

func (w *Worker) Run(ctx context.Context) { w.relay.Run(ctx) }

type rows struct{ q Store }

func interval(d time.Duration) pgtype.Interval {
	return pgtype.Interval{Microseconds: d.Microseconds(), Valid: true}
}

func (s rows) Claim(ctx context.Context, limit int, lease time.Duration) ([]outbox.Row, error) {
	claimed, err := s.q.ClaimFinanceOutboxEvents(ctx, db.ClaimFinanceOutboxEventsParams{
		Limit: int32(limit), LeaseFor: interval(lease),
	})
	if err != nil {
		return nil, err
	}
	out := make([]outbox.Row, len(claimed))
	for i, row := range claimed {
		out[i] = outbox.Row{
			ID:          pgconv.UUIDString(row.ID),
			Subject:     row.Subject,
			Payload:     row.Payload,
			Attempts:    row.Attempts,
			TraceParent: row.TraceParent,
		}
		if row.CreatedAt.Valid {
			out[i].CreatedAt = row.CreatedAt.Time
		}
	}
	return out, nil
}

func (s rows) MarkPublished(ctx context.Context, id string) error {
	uid, err := pgconv.UUID(id)
	if err != nil {
		return err
	}
	_, err = s.q.MarkFinanceOutboxPublished(ctx, uid)
	return err
}

func (s rows) RecordFailure(ctx context.Context, id string, cause error, retryAfter time.Duration) error {
	uid, err := pgconv.UUID(id)
	if err != nil {
		return err
	}
	_, err = s.q.RecordFinanceOutboxFailure(ctx, db.RecordFinanceOutboxFailureParams{
		ID: uid, LastError: cause.Error(), RetryAfter: interval(retryAfter),
	})
	return err
}

func (s rows) DeadLetter(ctx context.Context, id string, lastError string) error {
	uid, err := pgconv.UUID(id)
	if err != nil {
		return err
	}
	_, err = s.q.DeadLetterFinanceOutbox(ctx, db.DeadLetterFinanceOutboxParams{ID: uid, LastError: lastError})
	return err
}
