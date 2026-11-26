package members

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"strconv"
	"sync/atomic"
	"time"
	"unicode"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/encoding/protowire"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/access"
)

const (
	DurableJoined  = "notes-members-joined"
	DurableRemoved = "notes-members-removed"
	ConnectionName = "notes-members"
)

const (
	fieldFamilyID   protowire.Number = 1
	fieldUserID     protowire.Number = 2
	fieldOccurredAt protowire.Number = 4
	fieldRevision   protowire.Number = 5
)

var ErrBadPayload = errors.New("members: bad payload")

type Event struct {
	FamilyID   string
	UserID     string
	Revision   int64
	OccurredAt *time.Time
}

func ParseEvent(payload []byte) (Event, error) {
	var ev Event
	b := payload
	for len(b) > 0 {
		num, typ, n := protowire.ConsumeTag(b)
		if n < 0 {
			return Event{}, fmt.Errorf("%w: %w", ErrBadPayload, protowire.ParseError(n))
		}
		b = b[n:]
		switch {
		case num == fieldFamilyID && typ == protowire.BytesType:
			s, err := consumeString(&b)
			if err != nil {
				return Event{}, err
			}
			ev.FamilyID = s
		case num == fieldUserID && typ == protowire.BytesType:
			s, err := consumeString(&b)
			if err != nil {
				return Event{}, err
			}
			ev.UserID = s
		case num == fieldOccurredAt && typ == protowire.BytesType:
			raw, m := protowire.ConsumeBytes(b)
			if m < 0 {
				return Event{}, fmt.Errorf("%w: %w", ErrBadPayload, protowire.ParseError(m))
			}
			b = b[m:]
			var ts timestamppb.Timestamp
			if err := proto.Unmarshal(raw, &ts); err != nil {
				return Event{}, fmt.Errorf("%w: occurred_at: %w", ErrBadPayload, err)
			}
			at, err := javaInstant(ts.GetSeconds(), int64(ts.GetNanos()))
			if err != nil {
				return Event{}, err
			}
			ev.OccurredAt = &at
		case num == fieldRevision && typ == protowire.VarintType:
			v, m := protowire.ConsumeVarint(b)
			if m < 0 {
				return Event{}, fmt.Errorf("%w: %w", ErrBadPayload, protowire.ParseError(m))
			}
			b = b[m:]
			ev.Revision = int64(v)
		case typ == protowire.EndGroupType:
			return ev, nil
		default:
			m := protowire.ConsumeFieldValue(num, typ, b)
			if m < 0 {
				return Event{}, fmt.Errorf("%w: %w", ErrBadPayload, protowire.ParseError(m))
			}
			b = b[m:]
		}
	}
	return ev, nil
}

func consumeString(b *[]byte) (string, error) {
	raw, n := protowire.ConsumeBytes(*b)
	if n < 0 {
		return "", fmt.Errorf("%w: %w", ErrBadPayload, protowire.ParseError(n))
	}
	*b = (*b)[n:]
	if !utf8.Valid(raw) {
		return "", fmt.Errorf("%w: string is not UTF-8", ErrBadPayload)
	}
	return string(raw), nil
}

const (
	instantMinSecond int64 = -31557014167219200
	instantMaxSecond int64 = 31556889864403199
)

var errInstantRange = errors.New("members: occurred_at is outside the Instant range")

func javaInstant(seconds, nanos int64) (time.Time, error) {
	carry := nanos / 1_000_000_000
	rest := nanos % 1_000_000_000
	if rest < 0 {
		carry--
		rest += 1_000_000_000
	}
	if (carry > 0 && seconds > math.MaxInt64-carry) || (carry < 0 && seconds < math.MinInt64-carry) {
		return time.Time{}, errInstantRange
	}
	secs := seconds + carry
	if secs < instantMinSecond || secs > instantMaxSecond {
		return time.Time{}, errInstantRange
	}
	return time.Unix(secs, rest).UTC(), nil
}

func JavaUUID(s string) (pgtype.UUID, bool) {
	units := utf16.Encode([]rune(s))
	if len(units) > 36 {
		return pgtype.UUID{}, false
	}
	var dashes []int
	for i, u := range units {
		if u == '-' {
			dashes = append(dashes, i)
		}
	}
	if len(dashes) != 4 {
		return pgtype.UUID{}, false
	}
	d1, d2, d3, d4 := dashes[0], dashes[1], dashes[2], dashes[3]
	parts := [5][]uint16{units[:d1], units[d1+1 : d2], units[d2+1 : d3], units[d3+1 : d4], units[d4+1:]}
	var values [5]int64
	for i, part := range parts {
		v, ok := javaParseHexLong(part)
		if !ok {
			return pgtype.UUID{}, false
		}
		values[i] = v
	}
	most := uint64(values[0]) & 0xffffffff
	most = most<<16 | uint64(values[1])&0xffff
	most = most<<16 | uint64(values[2])&0xffff
	least := uint64(values[3]) & 0xffff
	least = least<<48 | uint64(values[4])&0xffffffffffff
	var out pgtype.UUID
	for i := range 8 {
		out.Bytes[i] = byte(most >> (56 - 8*i))
		out.Bytes[8+i] = byte(least >> (56 - 8*i))
	}
	out.Valid = true
	return out, true
}

func javaParseHexLong(units []uint16) (int64, bool) {
	if len(units) == 0 {
		return 0, false
	}
	negative := false
	i := 0
	switch units[0] {
	case '-':
		negative = true
		i = 1
	case '+':
		i = 1
	}
	if i == len(units) {
		return 0, false
	}
	limit := uint64(math.MaxInt64)
	if negative {
		limit = uint64(math.MaxInt64) + 1
	}
	var acc uint64
	for ; i < len(units); i++ {
		d := javaHexDigit(units[i])
		if d < 0 {
			return 0, false
		}
		if acc > (limit-uint64(d))/16 {
			return 0, false
		}
		acc = acc*16 + uint64(d)
	}
	if negative {
		return int64(-acc), true
	}
	return int64(acc), true
}

func javaHexDigit(u uint16) int {
	r := rune(u)
	switch {
	case r >= '0' && r <= '9':
		return int(r - '0')
	case r >= 'a' && r <= 'f':
		return int(r-'a') + 10
	case r >= 'A' && r <= 'F':
		return int(r-'A') + 10
	case r >= 0xFF21 && r <= 0xFF26:
		return int(r-0xFF21) + 10
	case r >= 0xFF41 && r <= 0xFF46:
		return int(r-0xFF41) + 10
	case utf16.IsSurrogate(r):
		return -1
	}
	for _, rng := range unicode.Nd.R16 {
		if r >= rune(rng.Lo) && r <= rune(rng.Hi) && rng.Stride == 1 {
			return int(r-rune(rng.Lo)) % 10
		}
	}
	return -1
}

type Beginner interface {
	Begin(ctx context.Context) (pgx.Tx, error)
}

type Projection struct {
	pool Beginner
	log  *slog.Logger
}

func NewProjection(pool Beginner, log *slog.Logger) *Projection {
	if log == nil {
		log = slog.Default()
	}
	return &Projection{pool: pool, log: log}
}

func (p *Projection) Handle(ctx context.Context, subject events.Subject, payload []byte) error {
	joined := subject == events.SubjectFamilyMemberJoined
	if !joined && subject != events.SubjectFamilyMemberRemoved {
		return nil
	}
	ev, err := ParseEvent(payload)
	if errors.Is(err, errInstantRange) {
		return err
	}
	if err != nil {
		p.log.ErrorContext(ctx, string(subject)+": bad payload", slog.String("error", err.Error()))
		return nil
	}
	family, okFamily := JavaUUID(ev.FamilyID)
	user, okUser := JavaUUID(ev.UserID)
	if !okFamily || !okUser {
		p.log.ErrorContext(ctx, string(subject)+": ids are not uuids")
		return nil
	}
	if ev.Revision <= 0 {
		p.log.ErrorContext(ctx, string(subject)+": revision is not positive", slog.Int64("revision", ev.Revision))
		return nil
	}
	if joined {
		_, err = p.Joined(ctx, family, user, ev.Revision)
	} else {
		_, err = p.Removed(ctx, family, user, ev.Revision, ev.OccurredAt)
	}
	return err
}

func (p *Projection) Joined(ctx context.Context, family, user pgtype.UUID, revision int64) (bool, error) {
	var applied bool
	err := pgx.BeginFunc(ctx, p.pool, func(tx pgx.Tx) error {
		if err := access.LockMember(ctx, tx, family, user); err != nil {
			return err
		}
		var err error
		applied, err = apply(ctx, tx, family, user, revision, false)
		return err
	})
	return applied, err
}

func (p *Projection) Removed(ctx context.Context, family, user pgtype.UUID, revision int64, occurredAt *time.Time) (bool, error) {
	var applied bool
	err := pgx.BeginFunc(ctx, p.pool, func(tx pgx.Tx) error {
		if err := access.LockMember(ctx, tx, family, user); err != nil {
			return err
		}
		var err error
		applied, err = apply(ctx, tx, family, user, revision, true)
		if err != nil {
			return err
		}
		q := db.New(tx)
		if applied {
			if _, err := q.DeleteMemberShares(ctx, db.DeleteMemberSharesParams{FamilyID: family, UserID: user}); err != nil {
				return fmt.Errorf("drop member shares: %w", err)
			}
		} else if occurredAt != nil {
			if occurredAt.Unix() < postgresMinSecond || occurredAt.Unix() >= postgresMaxSecond {
				return errTimestampRange
			}
			if _, err := q.DeleteMemberSharesBefore(ctx, db.DeleteMemberSharesBeforeParams{
				FamilyID: family, UserID: user, OccurredAt: pgconv.TimestampFrom(jdbcMicros(*occurredAt)),
			}); err != nil {
				return fmt.Errorf("drop member shares before %s: %w", occurredAt.Format(time.RFC3339Nano), err)
			}
		}
		return nil
	})
	return applied, err
}

const (
	postgresMinSecond int64 = -210866803200
	postgresMaxSecond int64 = 9224318016000
)

var errTimestampRange = errors.New("members: occurred_at is outside the Postgres timestamptz range")

func jdbcMicros(at time.Time) time.Time {
	if at.Nanosecond()%1000 > 499 {
		at = at.Add(time.Microsecond)
	}
	return at.Truncate(time.Microsecond)
}

func apply(ctx context.Context, tx pgx.Tx, family, user pgtype.UUID, revision int64, removed bool) (bool, error) {
	n, err := db.New(tx).ApplyMemberRevision(ctx, db.ApplyMemberRevisionParams{
		FamilyID: family, UserID: user, Revision: revision, Removed: removed,
	})
	if err != nil {
		return false, fmt.Errorf("apply member revision %s: %w", strconv.FormatInt(revision, 10), err)
	}
	return n > 0, nil
}

type Bus interface {
	Subscribe(ctx context.Context, subject events.Subject, durable string, h events.Handler) (func(), error)
}

type Connect func(ctx context.Context) (Bus, func(), error)

func DialNATS(url string) Connect {
	return func(context.Context) (Bus, func(), error) {
		bus, err := events.Connect(events.Config{
			URL:                  url,
			Name:                 ConnectionName,
			ConnectTimeout:       5 * time.Second,
			RetryOnFailedConnect: true,
		})
		if err != nil {
			return nil, nil, err
		}
		return bus, bus.Close, nil
	}
}

type Subscriber struct {
	projection *Projection
	connect    Connect
	log        *slog.Logger
	subscribed atomic.Bool
}

func NewSubscriber(projection *Projection, connect Connect, log *slog.Logger) *Subscriber {
	if log == nil {
		log = slog.Default()
	}
	return &Subscriber{projection: projection, connect: connect, log: log}
}

func (s *Subscriber) Subscribed() bool {
	return s.subscribed.Load()
}

func (s *Subscriber) Start(ctx context.Context) (stop func()) {
	return events.SubscribeEventually(ctx, s.log, s.subscribe)
}

func (s *Subscriber) subscribe(ctx context.Context) (func(), error) {
	bus, closeBus, err := s.connect(ctx)
	if err != nil {
		return nil, err
	}
	joined, err := bus.Subscribe(ctx, events.SubjectFamilyMemberJoined, DurableJoined, s.projection.Handle)
	if err != nil {
		closeBus()
		return nil, err
	}
	removed, err := bus.Subscribe(ctx, events.SubjectFamilyMemberRemoved, DurableRemoved, s.projection.Handle)
	if err != nil {
		joined()
		closeBus()
		return nil, err
	}
	s.subscribed.Store(true)
	s.log.InfoContext(ctx, "member projection subscribed")
	return func() {
		s.subscribed.Store(false)
		joined()
		removed()
		closeBus()
	}, nil
}
