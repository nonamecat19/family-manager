package events

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"
	"go.opentelemetry.io/otel/trace"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/logger"
)

type Subject string

const (
	SubjectFamilyMemberInvited Subject = "family.member.invited"
	SubjectFamilyMemberJoined  Subject = "family.member.joined"
	SubjectFamilyMemberRemoved Subject = "family.member.removed"

	SubjectFinanceTransactionCreated Subject = "finance.transaction.created"
	SubjectFinanceTransactionUpdated Subject = "finance.transaction.updated"
	SubjectFinanceTransactionDeleted Subject = "finance.transaction.deleted"
	SubjectFinanceTransferCreated    Subject = "finance.transfer.created"
	SubjectFinanceAccountCreated     Subject = "finance.account.created"
	SubjectFinanceAccountUpdated     Subject = "finance.account.updated"
	SubjectFinanceBudgetCreated      Subject = "finance.budget.created"
	SubjectFinanceBudgetUpdated      Subject = "finance.budget.updated"
	SubjectFinanceBudgetExceeded     Subject = "finance.budget.exceeded"
	SubjectFinanceBudgetRecovered    Subject = "finance.budget.recovered"
	SubjectFinanceTemplateUsed       Subject = "finance.template.used"
	SubjectFinanceRecurringPosted    Subject = "finance.recurring.posted"

	SubjectRecipesRecipeCreated Subject = "recipes.recipe.created"
	SubjectRecipesRecipeUpdated Subject = "recipes.recipe.updated"
	SubjectRecipesRecipeDeleted Subject = "recipes.recipe.deleted"
	SubjectRecipesMealPlanned   Subject = "recipes.meal.planned"

	SubjectNotesNoteCreated  Subject = "notes.note.created"
	SubjectNotesNoteUpdated  Subject = "notes.note.updated"
	SubjectNotesShareGranted Subject = "notes.share.granted"
	SubjectNotesNoteShared   Subject = "notes.note.shared"
	SubjectNotesCommentAdded Subject = "notes.comment.added"

	SubjectTasksTaskAssigned     Subject = "tasks.task.assigned"
	SubjectTasksTaskDue          Subject = "tasks.task.due"
	SubjectTasksBirthdayUpcoming Subject = "tasks.birthday.upcoming"
)

var ErrBadSubject = errors.New("events: subject must be <domain>.<entity>.<verb>")

func (s Subject) Domain() string {
	parts := strings.Split(string(s), ".")
	if len(parts) == 0 {
		return ""
	}
	return parts[0]
}

func (s Subject) Validate() error {
	parts := strings.Split(string(s), ".")
	if len(parts) != 3 {
		return fmt.Errorf("%w: got %q", ErrBadSubject, string(s))
	}
	for _, p := range parts {
		if p == "" {
			return fmt.Errorf("%w: got %q", ErrBadSubject, string(s))
		}
	}
	return nil
}

type Config struct {
	URL            string
	Name           string
	ConnectTimeout time.Duration

	RetryOnFailedConnect bool
}

type Bus struct {
	conn *nats.Conn
	js   jetstream.JetStream
}

func Connect(cfg Config) (*Bus, error) {
	if cfg.URL == "" {
		return nil, fmt.Errorf("events: empty URL")
	}
	timeout := cfg.ConnectTimeout
	if timeout == 0 {
		timeout = 5 * time.Second
	}

	opts := []nats.Option{nats.Name(cfg.Name), nats.Timeout(timeout)}
	if cfg.RetryOnFailedConnect {
		opts = append(opts, nats.RetryOnFailedConnect(true), nats.MaxReconnects(-1), nats.ReconnectWait(2*time.Second))
	}
	conn, err := nats.Connect(cfg.URL, opts...)
	if err != nil {
		return nil, fmt.Errorf("events: connect: %w", err)
	}

	js, err := jetstream.New(conn)
	if err != nil {
		conn.Close()
		return nil, fmt.Errorf("events: jetstream: %w", err)
	}
	return &Bus{conn: conn, js: js}, nil
}

const drainWait = 5 * time.Second

func (b *Bus) Close() {
	if b.conn == nil {
		return
	}
	if err := b.conn.Drain(); err != nil {
		b.conn.Close()
		return
	}
	deadline := time.Now().Add(drainWait)
	for !b.conn.IsClosed() {
		if time.Now().After(deadline) {
			b.conn.Close()
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func (b *Bus) EnsureStream(ctx context.Context, domain string) error {
	if domain == "" {
		return fmt.Errorf("events: empty domain")
	}
	_, err := b.js.CreateOrUpdateStream(ctx, StreamConfig(domain))
	if err != nil {
		return fmt.Errorf("events: ensure stream %s: %w", domain, err)
	}
	return nil
}

const StreamDuplicatesWindow = 2 * time.Hour

func StreamConfig(domain string) jetstream.StreamConfig {
	return jetstream.StreamConfig{
		Name:       strings.ToUpper(domain),
		Subjects:   []string{domain + ".>"},
		Retention:  jetstream.LimitsPolicy,
		MaxAge:     30 * 24 * time.Hour,
		Storage:    jetstream.FileStorage,
		Duplicates: StreamDuplicatesWindow,
	}
}

func (b *Bus) EnsureStreamEventually(ctx context.Context, domain string, log *slog.Logger) {
	wait := time.Second
	for {
		err := b.EnsureStream(ctx, domain)
		if err == nil {
			return
		}
		if ctx.Err() != nil {
			return
		}
		if log != nil {
			log.WarnContext(ctx, "ensure stream failed, retrying",
				slog.String("domain", domain), slog.String("error", err.Error()))
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		if wait < 30*time.Second {
			wait *= 2
		}
	}
}

func (b *Bus) Publish(ctx context.Context, subject Subject, msg proto.Message) error {
	return b.publish(ctx, subject, msg, "")
}

func (b *Bus) PublishWithID(ctx context.Context, subject Subject, messageID string, msg proto.Message) error {
	if messageID == "" {
		return fmt.Errorf("events: empty event ID")
	}
	return b.publish(ctx, subject, msg, messageID)
}

func (b *Bus) publish(ctx context.Context, subject Subject, msg proto.Message, eventID string) error {
	if err := subject.Validate(); err != nil {
		return err
	}
	payload, err := proto.Marshal(msg)
	if err != nil {
		return fmt.Errorf("events: marshal %s: %w", subject, err)
	}
	ctx, span := startSpan(ctx, "publish", subject, trace.SpanKindProducer)
	m := message(ctx, subject, payload, eventID)
	_, err = b.js.PublishMsg(ctx, m)
	endSpan(span, err)
	if err != nil {
		return fmt.Errorf("events: publish %s: %w", subject, err)
	}
	return nil
}

func message(ctx context.Context, subject Subject, payload []byte, eventID string) *nats.Msg {
	m := &nats.Msg{Subject: string(subject), Data: payload}
	if id := logger.RequestID(ctx); id != "" {
		m.Header = nats.Header{RequestIDHeader: []string{id}}
	}
	if eventID != "" {
		if m.Header == nil {
			m.Header = nats.Header{}
		}
		m.Header.Set(jetstream.MsgIDHeader, eventID)
	}
	inject(ctx, m)
	return m
}

const RequestIDHeader = "X-Request-Id"

const maxDeliver = 5

const (
	consumerBuffer     = 16
	slowConsumerBuffer = 1
	consumerAckPending = 1000
	consumerStopWait   = 5 * time.Second
)

func bufferFor(opts SubscribeOptions) int {
	if opts.Heartbeat > 0 {
		return slowConsumerBuffer
	}
	return consumerBuffer
}

func consumerConfig(subject Subject, durable string) jetstream.ConsumerConfig {
	return jetstream.ConsumerConfig{
		Durable:       durable,
		FilterSubject: string(subject),
		AckPolicy:     jetstream.AckExplicitPolicy,
		MaxDeliver:    maxDeliver,
		MaxAckPending: consumerAckPending,
	}
}

var redeliveryBackoff = []time.Duration{
	1 * time.Second,
	5 * time.Second,
	30 * time.Second,
	2 * time.Minute,
}

type ackable interface {
	Subject() string
	Data() []byte
	Headers() nats.Header
	Ack() error
	NakWithDelay(delay time.Duration) error
	InProgress() error
	Metadata() (*jetstream.MsgMetadata, error)
}

func dispatch(ctx context.Context, h Handler, m ackable) {
	dispatchWith(ctx, h, m, SubscribeOptions{})
}

func dispatchWith(ctx context.Context, h Handler, m ackable, opts SubscribeOptions) {
	if id := m.Headers().Get(RequestIDHeader); id != "" {
		ctx = logger.WithRequestID(ctx, id)
	}
	ctx, span := startSpan(extract(ctx, m.Headers()), "process", Subject(m.Subject()), trace.SpanKindConsumer)

	stop := heartbeat(m, opts.Heartbeat)
	err := func() (err error) {
		defer func() {
			if r := recover(); r != nil {
				err = fmt.Errorf("events: handler panicked: %v", r)
			}
		}()
		return h(ctx, Subject(m.Subject()), m.Data())
	}()
	stop()
	endSpan(span, err)

	if err == nil {
		_ = m.Ack()
		return
	}
	_ = m.NakWithDelay(backoffFor(m))
}

func backoffFor(m ackable) time.Duration {
	meta, err := m.Metadata()
	if err != nil || meta == nil || meta.NumDelivered == 0 {
		return redeliveryBackoff[0]
	}
	i := int(meta.NumDelivered) - 1
	if i >= len(redeliveryBackoff) {
		i = len(redeliveryBackoff) - 1
	}
	return redeliveryBackoff[i]
}

func heartbeat(m ackable, every time.Duration) func() {
	if every <= 0 {
		return func() {}
	}
	done := make(chan struct{})
	finished := make(chan struct{})
	go func() {
		defer close(finished)
		ticker := time.NewTicker(every)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				_ = m.InProgress()
			}
		}
	}()
	return func() {
		close(done)
		<-finished
	}
}

type Handler func(ctx context.Context, subject Subject, payload []byte) error

type SubscribeOptions struct {
	Heartbeat time.Duration
}

func (b *Bus) Subscribe(ctx context.Context, subject Subject, durable string, h Handler) (func(), error) {
	return b.SubscribeWith(ctx, subject, durable, h, SubscribeOptions{})
}

func (b *Bus) SubscribeWith(
	ctx context.Context, subject Subject, durable string, h Handler, opts SubscribeOptions,
) (func(), error) {
	if err := subject.Validate(); err != nil {
		return nil, err
	}
	stream, err := b.js.Stream(ctx, strings.ToUpper(subject.Domain()))
	if err != nil {
		return nil, fmt.Errorf("events: stream %s: %w", subject.Domain(), err)
	}

	cons, err := stream.CreateOrUpdateConsumer(ctx, consumerConfig(subject, durable))
	if err != nil {
		return nil, fmt.Errorf("events: consumer %s: %w", durable, err)
	}

	exhaustedTotal.WithLabelValues(string(subject))
	handlerCtx, cancelHandlers := handlerContext(ctx)
	cc, err := cons.Consume(
		func(m jetstream.Msg) { dispatchWith(handlerCtx, observed(subject, m, h), m, opts) },
		jetstream.PullMaxMessages(bufferFor(opts)),
	)
	if err != nil {
		cancelHandlers()
		return nil, fmt.Errorf("events: consume %s: %w", durable, err)
	}
	return func() {
		stopConsumer(cc, consumerStopWait)
		cancelHandlers()
	}, nil
}

func handlerContext(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithCancel(context.WithoutCancel(ctx))
}

type stoppable interface {
	Stop()
	Closed() <-chan struct{}
}

func stopConsumer(cc stoppable, wait time.Duration) {
	closed := cc.Closed()
	cc.Stop()
	timer := time.NewTimer(wait)
	defer timer.Stop()
	select {
	case <-closed:
	case <-timer.C:
	}
}
