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
	"github.com/nnc/family-manager/libs/go/rpc"
	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
	"github.com/nnc/family-manager/services/finance/db"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
)

const MaxPoisonAttempts = 5

var errCorruptPayload = errors.New("corrupt payload")

type Store interface {
	DeadLetterFinanceOutbox(context.Context, db.DeadLetterFinanceOutboxParams) (int64, error)
	ClaimFinanceOutboxEvents(context.Context, db.ClaimFinanceOutboxEventsParams) ([]db.FinanceEventOutbox, error)
	MarkFinanceOutboxPublished(context.Context, pgtype.UUID) (int64, error)
	RecordFinanceOutboxFailure(context.Context, db.RecordFinanceOutboxFailureParams) (int64, error)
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
	return &Worker{store: store, publisher: publisher, log: log, interval: time.Second, lease: time.Minute, timeout: 10 * time.Second}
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

func (w *Worker) drain(ctx context.Context) {
	for ctx.Err() == nil {
		started := time.Now()
		rows, err := w.store.ClaimFinanceOutboxEvents(ctx, db.ClaimFinanceOutboxEventsParams{
			Limit: 1, LeaseFor: pgtype.Interval{Microseconds: w.lease.Microseconds(), Valid: true},
		})
		if err != nil {
			if ctx.Err() == nil {
				w.log.WarnContext(ctx, "finance outbox claim failed", slog.String("error", err.Error()))
				rpc.ObserveBatch(rpc.WorkerFinanceOutbox, started, 0, 0, err)
			}
			return
		}
		if len(rows) == 0 {
			rpc.ObserveOldestPending(rpc.WorkerFinanceOutbox, 0)
			return
		}
		rpc.ObserveOldestPending(rpc.WorkerFinanceOutbox, oldestAge(rows))
		succeeded, failed := 0, 0
		for _, row := range rows {
			if ctx.Err() != nil {
				break
			}
			if w.deliver(ctx, row) {
				succeeded++
			} else {
				failed++
			}
		}
		rpc.ObserveBatch(rpc.WorkerFinanceOutbox, started, succeeded, failed, nil)
	}
}

func oldestAge(rows []db.FinanceEventOutbox) time.Duration {
	var oldest time.Duration
	for _, row := range rows {
		if row.CreatedAt.Valid {
			oldest = max(oldest, time.Since(row.CreatedAt.Time))
		}
	}
	return oldest
}

func (w *Worker) deliver(ctx context.Context, row db.FinanceEventOutbox) bool {
	subject := events.Subject(row.Subject)
	msg, err := decode(subject, row.Payload)
	if errors.Is(err, errCorruptPayload) && row.Attempts+1 >= MaxPoisonAttempts {
		persistCtx, cancel := context.WithTimeout(ctx, w.timeout)
		_, saveErr := w.store.DeadLetterFinanceOutbox(persistCtx, db.DeadLetterFinanceOutboxParams{
			ID: row.ID, LastError: "dead-lettered: " + err.Error(),
		})
		cancel()
		if saveErr != nil {
			w.log.ErrorContext(ctx, "finance outbox dead-letter failed", slog.String("id", pgconv.UUIDString(row.ID)), slog.String("error", saveErr.Error()))
			return false
		}
		w.log.ErrorContext(ctx, "finance outbox row dead-lettered", slog.String("id", pgconv.UUIDString(row.ID)),
			slog.String("subject", row.Subject), slog.String("error", err.Error()))
		return false
	}
	if err == nil && w.publisher == nil {
		err = fmt.Errorf("finance outbox: event bus unavailable")
	}
	if err == nil {
		publishCtx, cancel := context.WithTimeout(events.WithTraceParent(ctx, row.TraceParent), w.timeout)
		err = w.publisher.PublishWithID(publishCtx, subject, pgconv.UUIDString(row.ID), msg)
		cancel()
	}
	if err != nil {
		delay := retryDelay(row.Attempts)
		persistCtx, cancel := context.WithTimeout(ctx, w.timeout)
		_, saveErr := w.store.RecordFinanceOutboxFailure(persistCtx, db.RecordFinanceOutboxFailureParams{
			ID: row.ID, LastError: err.Error(), RetryAfter: pgtype.Interval{Microseconds: delay.Microseconds(), Valid: true},
		})
		cancel()
		if saveErr != nil {
			w.log.ErrorContext(ctx, "finance outbox retry state failed", slog.String("id", pgconv.UUIDString(row.ID)), slog.String("error", saveErr.Error()))
		}
		w.log.WarnContext(ctx, "finance outbox publish failed", slog.String("id", pgconv.UUIDString(row.ID)),
			slog.String("subject", row.Subject), slog.String("error", err.Error()))
		return false
	}
	persistCtx, cancel := context.WithTimeout(ctx, w.timeout)
	_, err = w.store.MarkFinanceOutboxPublished(persistCtx, row.ID)
	cancel()
	if err != nil {
		w.log.WarnContext(ctx, "finance outbox ack persistence failed", slog.String("id", pgconv.UUIDString(row.ID)), slog.String("error", err.Error()))
		return false
	}
	return true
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
	case events.SubjectFinanceTransactionCreated:
		msg = &financev1.TransactionCreatedEvent{}
	case events.SubjectFinanceTransactionUpdated:
		msg = &financev1.TransactionUpdatedEvent{}
	case events.SubjectFinanceTransactionDeleted:
		msg = &financev1.TransactionDeletedEvent{}
	case events.SubjectFinanceTransferCreated:
		msg = &financev1.TransferCreatedEvent{}
	case events.SubjectFinanceAccountCreated:
		msg = &financev1.AccountCreatedEvent{}
	case events.SubjectFinanceAccountUpdated:
		msg = &financev1.AccountUpdatedEvent{}
	case events.SubjectFinanceBudgetCreated:
		msg = &financev1.BudgetCreatedEvent{}
	case events.SubjectFinanceBudgetUpdated:
		msg = &financev1.BudgetUpdatedEvent{}
	case events.SubjectFinanceBudgetExceeded:
		msg = &financev1.BudgetExceededEvent{}
	case events.SubjectFinanceBudgetRecovered:
		msg = &financev1.BudgetRecoveredEvent{}
	case events.SubjectFinanceTemplateUsed:
		msg = &financev1.TemplateUsedEvent{}
	case events.SubjectFinanceRecurringPosted:
		msg = &financev1.RecurringPostedEvent{}
	case events.Subject("finance.installment.paid_off"):
		msg = &financev1.InstallmentPaidOffEvent{}
	case events.Subject("finance.subscription.posted"):
		msg = &financev1.SubscriptionPostedEvent{}
	case events.Subject("finance.subscription.skipped"):
		msg = &financev1.SubscriptionSkippedEvent{}
	default:
		return nil, fmt.Errorf("finance outbox: unsupported subject %q", subject)
	}
	if err := protojson.Unmarshal(payload, msg); err != nil {
		lenient := protojson.UnmarshalOptions{DiscardUnknown: true}
		if lenient.Unmarshal(payload, msg.ProtoReflect().New().Interface()) != nil {
			err = fmt.Errorf("%w: %w", errCorruptPayload, err)
		}
		return nil, fmt.Errorf("finance outbox: decode %s: %w", subject, err)
	}
	return msg, nil
}
