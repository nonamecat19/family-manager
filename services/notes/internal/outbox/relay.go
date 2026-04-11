package outbox

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/rpc"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
)

const (
	Batch                    = 50
	Interval                 = time.Second
	Worker        rpc.Worker = "notes_outbox"
	maxRetryDelay            = 300
	maxRetryShift            = 9
	publishWait              = 10 * time.Second
	storeWait                = 30 * time.Second
)

type Publisher interface {
	EnsureStream(ctx context.Context, domain string) error
	PublishWithID(ctx context.Context, subject events.Subject, messageID string, msg proto.Message) error
}

type Pool interface {
	db.DBTX
	Begin(ctx context.Context) (pgx.Tx, error)
}

type Relay struct {
	pool     Pool
	bus      Publisher
	log      *slog.Logger
	interval time.Duration

	mu          sync.Mutex
	streamReady bool
}

func NewRelay(pool Pool, bus Publisher, log *slog.Logger) *Relay {
	if log == nil {
		log = slog.Default()
	}
	return &Relay{pool: pool, bus: bus, log: log, interval: Interval}
}

func (r *Relay) Run(ctx context.Context) {
	timer := time.NewTimer(r.interval)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		if err := r.PublishPending(ctx); err != nil && ctx.Err() == nil {
			r.log.ErrorContext(ctx, "notes outbox relay failed", slog.String("error", err.Error()))
		}
		timer.Reset(r.interval)
	}
}

func (r *Relay) PublishPending(ctx context.Context) error {
	started := time.Now()
	published, failed := 0, 0
	storeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), storeWait+Batch*publishWait)
	defer cancel()
	err := pgx.BeginFunc(storeCtx, r.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		pending, err := q.ClaimNoteEvents(storeCtx, Batch)
		if err != nil {
			return fmt.Errorf("claim notes events: %w", err)
		}
		if len(pending) == 0 {
			return nil
		}
		for _, event := range pending {
			err := r.publish(ctx, event)
			if err != nil && ctx.Err() != nil {
				return nil
			}
			if err != nil {
				failed++
				message := err.Error()
				if err := q.RecordNoteEventFailure(storeCtx, db.RecordNoteEventFailureParams{
					ID: event.ID, LastError: &message, DelaySeconds: RetryDelay(event.Attempts).Seconds(),
				}); err != nil {
					return fmt.Errorf("record notes event failure: %w", err)
				}
				r.log.WarnContext(ctx, "notes event publish failed", slog.String("subject", event.Subject),
					slog.String("event_id", pgconv.UUIDString(event.ID)), slog.String("error", message))
				return nil
			}
			if err := q.MarkNoteEventPublished(storeCtx, event.ID); err != nil {
				return fmt.Errorf("mark notes event published: %w", err)
			}
			published++
		}
		return nil
	})
	if published+failed > 0 || err != nil {
		rpc.ObserveBatch(Worker, started, published, failed, err)
	}
	return err
}

func (r *Relay) publish(ctx context.Context, event db.ClaimNoteEventsRow) error {
	msg, err := Decode(events.Subject(event.Subject), event.Payload)
	if err != nil {
		return err
	}
	publishCtx, cancel := context.WithTimeout(ctx, publishWait)
	defer cancel()
	if err := r.ensureStream(publishCtx); err != nil {
		return err
	}
	err = r.bus.PublishWithID(publishCtx, events.Subject(event.Subject), pgconv.UUIDString(event.ID), msg)
	if err != nil {
		r.mu.Lock()
		r.streamReady = false
		r.mu.Unlock()
	}
	return err
}

func (r *Relay) ensureStream(ctx context.Context) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.streamReady {
		return nil
	}
	if r.bus == nil {
		return errors.New("notes outbox: event bus unavailable")
	}
	if err := r.bus.EnsureStream(ctx, Domain); err != nil {
		return err
	}
	r.streamReady = true
	return nil
}

func (r *Relay) OldestUnpublishedSeconds(ctx context.Context) (float64, error) {
	return db.New(r.pool).OldestUnpublishedNoteEventAge(ctx)
}

func RetryDelay(attempts int32) time.Duration {
	shift := min(attempts, maxRetryShift)
	if shift < 0 {
		shift = 0
	}
	return time.Duration(min(maxRetryDelay, int64(1)<<shift)) * time.Second
}

func Decode(subject events.Subject, payload []byte) (proto.Message, error) {
	var msg proto.Message
	switch subject {
	case SubjectNoteShared:
		msg = &notesv1.NoteSharedEvent{}
	case SubjectCommentAdded:
		msg = &notesv1.CommentAddedEvent{}
	default:
		return nil, fmt.Errorf("notes outbox: unsupported subject %q", subject)
	}
	if err := proto.Unmarshal(payload, msg); err != nil {
		return nil, fmt.Errorf("notes outbox: decode %s: %w", subject, err)
	}
	return msg, nil
}
