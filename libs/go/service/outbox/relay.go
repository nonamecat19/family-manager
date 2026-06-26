package outbox

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/rpc"
)

const (
	DefaultMaxPoisonAttempts = 5
	DefaultInterval          = time.Second
	DefaultLease             = time.Minute
	DefaultPublishTimeout    = 10 * time.Second
	maxRetryDelay            = 5 * time.Minute
)

var ErrCorruptPayload = errors.New("corrupt payload")

type Row struct {
	ID          string
	Subject     string
	Payload     []byte
	Attempts    int64
	CreatedAt   time.Time
	TraceParent *string
}

type Store interface {
	Claim(ctx context.Context, limit int, lease time.Duration) ([]Row, error)
	MarkPublished(ctx context.Context, id string) error
	RecordFailure(ctx context.Context, id string, cause error, retryAfter time.Duration) error
	DeadLetter(ctx context.Context, id string, lastError string) error
}

type TxStore interface {
	InTx(ctx context.Context, fn func(Store) error) error
}

type Publisher interface {
	PublishWithID(ctx context.Context, subject events.Subject, messageID string, msg proto.Message) error
}

type Registry map[events.Subject]func() proto.Message

type Codec func(payload []byte, msg proto.Message) (corrupt bool, err error)

func Binary(payload []byte, msg proto.Message) (bool, error) {
	if err := proto.Unmarshal(payload, msg); err != nil {
		return true, err
	}
	return false, nil
}

func JSON(payload []byte, msg proto.Message) (bool, error) {
	err := protojson.Unmarshal(payload, msg)
	if err == nil {
		return false, nil
	}
	lenient := protojson.UnmarshalOptions{DiscardUnknown: true}
	return lenient.Unmarshal(payload, msg.ProtoReflect().New().Interface()) != nil, err
}

type Logs struct {
	IDKey            string
	ClaimFailed      string
	RelayFailed      string
	DeadLettered     string
	DeadLetterFailed string
	RetryStateFailed string
	PublishFailed    string
	AckFailed        string
}

func ServiceLogs(service string) Logs {
	prefix := service + " outbox "
	return Logs{
		IDKey:            "id",
		ClaimFailed:      prefix + "claim failed",
		RelayFailed:      prefix + "relay failed",
		DeadLettered:     prefix + "row dead-lettered",
		DeadLetterFailed: prefix + "dead-letter failed",
		RetryStateFailed: prefix + "retry state failed",
		PublishFailed:    prefix + "publish failed",
		AckFailed:        prefix + "ack persistence failed",
	}
}

type Options struct {
	Service   string
	Store     Store
	Tx        TxStore
	Publisher Publisher
	Registry  Registry
	Codec     Codec
	Worker    rpc.Worker
	Log       *slog.Logger
	Logs      *Logs

	Batch             int
	Lease             time.Duration
	Interval          time.Duration
	PublishTimeout    time.Duration
	PersistTimeout    time.Duration
	MaxPoisonAttempts int64
	RetryDelay        func(attempts int64) time.Duration
	StopOnShutdown    bool

	Unavailable        error
	UnsupportedSubject func(subject events.Subject) error
	DecodeError        func(subject events.Subject, err error) error
}

type Relay struct {
	o    Options
	logs Logs
}

func New(o Options) *Relay {
	if o.Log == nil {
		o.Log = slog.Default()
	}
	if o.Codec == nil {
		o.Codec = Binary
	}
	if o.Batch <= 0 {
		o.Batch = 1
	}
	if o.Lease <= 0 {
		o.Lease = DefaultLease
	}
	if o.Interval <= 0 {
		o.Interval = DefaultInterval
	}
	if o.PublishTimeout <= 0 {
		o.PublishTimeout = DefaultPublishTimeout
	}
	if o.MaxPoisonAttempts == 0 {
		o.MaxPoisonAttempts = DefaultMaxPoisonAttempts
	}
	if o.RetryDelay == nil {
		o.RetryDelay = Backoff
	}
	service := o.Service
	if o.Unavailable == nil {
		o.Unavailable = fmt.Errorf("%s outbox: event bus unavailable", service)
	}
	if o.UnsupportedSubject == nil {
		o.UnsupportedSubject = func(subject events.Subject) error {
			return fmt.Errorf("%s outbox: unsupported subject %q", service, subject)
		}
	}
	if o.DecodeError == nil {
		o.DecodeError = func(subject events.Subject, err error) error {
			return fmt.Errorf("%s outbox: decode %s: %w", service, subject, err)
		}
	}
	logs := ServiceLogs(service)
	if o.Logs != nil {
		logs = *o.Logs
	}
	return &Relay{o: o, logs: logs}
}

func Backoff(attempts int64) time.Duration {
	d := time.Second
	for i := int64(0); i < attempts && d < maxRetryDelay; i++ {
		d *= 2
	}
	return min(d, maxRetryDelay)
}

func (r *Relay) Decode(subject events.Subject, payload []byte) (proto.Message, error) {
	newMsg, ok := r.o.Registry[subject]
	if !ok {
		return nil, r.o.UnsupportedSubject(subject)
	}
	msg := newMsg()
	corrupt, err := r.o.Codec(payload, msg)
	if err == nil {
		return msg, nil
	}
	if corrupt {
		err = fmt.Errorf("%w: %w", ErrCorruptPayload, err)
	}
	return nil, r.o.DecodeError(subject, err)
}

func (r *Relay) Run(ctx context.Context) {
	if r.o.Tx != nil {
		r.runTx(ctx)
		return
	}
	ticker := time.NewTicker(r.o.Interval)
	defer ticker.Stop()
	for {
		if ctx.Err() != nil {
			return
		}
		_ = r.Drain(ctx)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (r *Relay) runTx(ctx context.Context) {
	ticker := time.NewTicker(r.o.Interval)
	defer ticker.Stop()
	for {
		worked, err := r.ProcessOne(ctx)
		if err != nil {
			r.o.Log.ErrorContext(ctx, r.logs.RelayFailed, slog.String("error", err.Error()))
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
		if r.o.Tx == nil && ctx.Err() != nil {
			return nil
		}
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
	if r.o.Tx != nil {
		return r.processTx(ctx)
	}
	return r.processLease(ctx)
}

func (r *Relay) processLease(ctx context.Context) (bool, error) {
	started := time.Now()
	rows, err := r.o.Store.Claim(ctx, r.o.Batch, r.o.Lease)
	if err != nil {
		if ctx.Err() == nil {
			r.o.Log.WarnContext(ctx, r.logs.ClaimFailed, slog.String("error", err.Error()))
			rpc.ObserveBatch(r.o.Worker, started, 0, 0, err)
		}
		return false, err
	}
	if len(rows) == 0 {
		rpc.ObserveOldestPending(r.o.Worker, 0)
		return false, nil
	}
	rpc.ObserveOldestPending(r.o.Worker, oldestAge(rows))
	succeeded, failed := 0, 0
	for _, row := range rows {
		if ctx.Err() != nil {
			break
		}
		if r.deliverLease(ctx, row) {
			succeeded++
		} else {
			failed++
		}
	}
	rpc.ObserveBatch(r.o.Worker, started, succeeded, failed, nil)
	return true, nil
}

func oldestAge(rows []Row) time.Duration {
	var oldest time.Duration
	for _, row := range rows {
		if !row.CreatedAt.IsZero() {
			oldest = max(oldest, time.Since(row.CreatedAt))
		}
	}
	return oldest
}

func (r *Relay) persist(ctx context.Context, fn func(context.Context) error) error {
	if r.o.PersistTimeout <= 0 {
		return fn(ctx)
	}
	persistCtx, cancel := context.WithTimeout(ctx, r.o.PersistTimeout)
	defer cancel()
	return fn(persistCtx)
}

func (r *Relay) poisoned(row Row, err error) bool {
	return errors.Is(err, ErrCorruptPayload) && r.o.MaxPoisonAttempts > 0 && row.Attempts+1 >= r.o.MaxPoisonAttempts
}

func (r *Relay) publish(ctx context.Context, row Row, msg proto.Message) error {
	if r.o.Publisher == nil {
		return r.o.Unavailable
	}
	publishCtx, cancel := context.WithTimeout(events.WithTraceParent(ctx, row.TraceParent), r.o.PublishTimeout)
	defer cancel()
	return r.o.Publisher.PublishWithID(publishCtx, events.Subject(row.Subject), row.ID, msg)
}

func (r *Relay) deliverLease(ctx context.Context, row Row) bool {
	id := slog.String(r.logs.IDKey, row.ID)
	msg, err := r.Decode(events.Subject(row.Subject), row.Payload)
	if r.poisoned(row, err) {
		saveErr := r.persist(ctx, func(ctx context.Context) error {
			return r.o.Store.DeadLetter(ctx, row.ID, "dead-lettered: "+err.Error())
		})
		if saveErr != nil {
			r.o.Log.ErrorContext(ctx, r.logs.DeadLetterFailed, id, slog.String("error", saveErr.Error()))
			return false
		}
		r.o.Log.ErrorContext(ctx, r.logs.DeadLettered, id,
			slog.String("subject", row.Subject), slog.String("error", err.Error()))
		return false
	}
	if err == nil {
		err = r.publish(ctx, row, msg)
	}
	if err != nil {
		delay := r.o.RetryDelay(row.Attempts)
		saveErr := r.persist(ctx, func(ctx context.Context) error {
			return r.o.Store.RecordFailure(ctx, row.ID, err, delay)
		})
		if saveErr != nil {
			r.o.Log.ErrorContext(ctx, r.logs.RetryStateFailed, id, slog.String("error", saveErr.Error()))
		}
		r.o.Log.WarnContext(ctx, r.logs.PublishFailed, id,
			slog.String("subject", row.Subject), slog.String("error", err.Error()))
		return false
	}
	if err := r.persist(ctx, func(ctx context.Context) error { return r.o.Store.MarkPublished(ctx, row.ID) }); err != nil {
		r.o.Log.WarnContext(ctx, r.logs.AckFailed, id, slog.String("error", err.Error()))
		return false
	}
	return true
}

func (r *Relay) processTx(ctx context.Context) (bool, error) {
	worked := false
	succeeded, failed := 0, 0
	started := time.Now()
	err := r.o.Tx.InTx(ctx, func(s Store) error {
		rows, err := s.Claim(ctx, r.o.Batch, r.o.Lease)
		if err != nil {
			return err
		}
		for _, row := range rows {
			worked = true
			published, err := r.deliverTx(ctx, s, row)
			if err != nil {
				failed++
				return err
			}
			if !published {
				failed++
				return nil
			}
			succeeded++
		}
		return nil
	})
	if err != nil {
		failed += succeeded
		succeeded = 0
	}
	if ctx.Err() == nil && (worked || err != nil) {
		rpc.ObserveBatch(r.o.Worker, started, succeeded, failed, err)
	}
	return worked, err
}

func (r *Relay) deliverTx(ctx context.Context, s Store, row Row) (bool, error) {
	id := slog.String(r.logs.IDKey, row.ID)
	msg, err := r.Decode(events.Subject(row.Subject), row.Payload)
	if r.poisoned(row, err) {
		if saveErr := s.DeadLetter(ctx, row.ID, "dead-lettered: "+err.Error()); saveErr != nil {
			return false, saveErr
		}
		r.o.Log.ErrorContext(ctx, r.logs.DeadLettered, id,
			slog.String("subject", row.Subject), slog.String("error", err.Error()))
		return false, nil
	}
	if err == nil {
		err = r.publish(ctx, row, msg)
		if err != nil && r.o.StopOnShutdown && ctx.Err() != nil {
			return false, nil
		}
	}
	if err != nil {
		if saveErr := s.RecordFailure(ctx, row.ID, err, r.o.RetryDelay(row.Attempts)); saveErr != nil {
			return false, saveErr
		}
		r.o.Log.WarnContext(ctx, r.logs.PublishFailed, id,
			slog.String("subject", row.Subject), slog.String("error", err.Error()))
		return false, nil
	}
	if err := s.MarkPublished(ctx, row.ID); err != nil {
		return false, err
	}
	return true, nil
}
