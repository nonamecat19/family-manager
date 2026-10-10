package membership

import (
	"context"
	"errors"
	"fmt"
	"log/slog"

	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
)

type Bus interface {
	Subscribe(ctx context.Context, subject events.Subject, durable string, h events.Handler) (func(), error)
}

type Change struct {
	Subject  events.Subject
	Removed  bool
	FamilyID string
	UserID   string
	Family   pgtype.UUID
	User     pgtype.UUID
	Revision int64
	Event    any
}

type SkipReason int

const (
	SkipBadPayload SkipReason = iota + 1
	SkipBadFamilyID
	SkipBadUserID
	SkipBadRevision
)

type Skip struct {
	Reason   SkipReason
	Subject  events.Subject
	FamilyID string
	UserID   string
	Revision int64
	Err      error
}

func (s *Skip) Error() string {
	switch s.Reason {
	case SkipBadPayload:
		return fmt.Sprintf("%s: bad payload: %v", s.Subject, s.Err)
	case SkipBadFamilyID:
		return fmt.Sprintf("%s: family id %q is not a uuid", s.Subject, s.FamilyID)
	case SkipBadUserID:
		return fmt.Sprintf("%s: user id %q is not a uuid", s.Subject, s.UserID)
	default:
		return fmt.Sprintf("%s: revision %d is not positive", s.Subject, s.Revision)
	}
}

func (s *Skip) Unwrap() error { return s.Err }

type Decoder func(ctx context.Context, subject events.Subject, payload []byte) (Change, error)

type Options struct {
	DurableJoined  string
	DurableRemoved string
	Apply          func(ctx context.Context, c Change) error
	Decode         Decoder
	OnSkip         func(ctx context.Context, s *Skip)
	Log            *slog.Logger
}

type Projection struct {
	o Options
}

func New(o Options) *Projection {
	if o.Log == nil {
		o.Log = slog.Default()
	}
	if o.Decode == nil {
		o.Decode = DecodeProto
	}
	if o.OnSkip == nil {
		log := o.Log
		o.OnSkip = func(ctx context.Context, s *Skip) { LogSkip(ctx, log, s) }
	}
	return &Projection{o: o}
}

func (p *Projection) Subscribe(ctx context.Context, bus Bus) (func(), error) {
	joined, err := bus.Subscribe(ctx, events.SubjectFamilyMemberJoined, p.o.DurableJoined, p.Handle)
	if err != nil {
		return nil, err
	}
	removed, err := bus.Subscribe(ctx, events.SubjectFamilyMemberRemoved, p.o.DurableRemoved, p.Handle)
	if err != nil {
		joined()
		return nil, err
	}
	return func() {
		joined()
		removed()
	}, nil
}

func (p *Projection) Handle(ctx context.Context, subject events.Subject, payload []byte) error {
	if subject != events.SubjectFamilyMemberJoined && subject != events.SubjectFamilyMemberRemoved {
		return nil
	}
	change, err := p.o.Decode(ctx, subject, payload)
	var skip *Skip
	if errors.As(err, &skip) {
		p.o.OnSkip(ctx, skip)
		return nil
	}
	if err != nil {
		return err
	}
	change.Subject = subject
	change.Removed = subject == events.SubjectFamilyMemberRemoved
	return p.o.Apply(ctx, change)
}

type membershipEvent interface {
	proto.Message
	GetFamilyId() string
	GetUserId() string
	GetRevision() int64
}

func DecodeProto(_ context.Context, subject events.Subject, payload []byte) (Change, error) {
	var ev membershipEvent
	switch subject {
	case events.SubjectFamilyMemberJoined:
		ev = &familyv1.MemberJoinedEvent{}
	case events.SubjectFamilyMemberRemoved:
		ev = &familyv1.MemberRemovedEvent{}
	default:
		return Change{}, fmt.Errorf("membership: unsupported subject %q", subject)
	}
	if err := proto.Unmarshal(payload, ev); err != nil {
		return Change{}, &Skip{Reason: SkipBadPayload, Subject: subject, Err: err}
	}
	return Validate(subject, ev.GetFamilyId(), ev.GetUserId(), ev.GetRevision(), ev, pgconv.UUID)
}

func Validate(
	subject events.Subject, familyID, userID string, revision int64, event any,
	parse func(string) (pgtype.UUID, error),
) (Change, error) {
	skip := &Skip{Subject: subject, FamilyID: familyID, UserID: userID, Revision: revision}
	family, err := parse(familyID)
	if err != nil {
		skip.Reason, skip.Err = SkipBadFamilyID, err
		return Change{}, skip
	}
	user, err := parse(userID)
	if err != nil {
		skip.Reason, skip.Err = SkipBadUserID, err
		return Change{}, skip
	}
	if revision <= 0 {
		skip.Reason = SkipBadRevision
		return Change{}, skip
	}
	return Change{
		Subject:  subject,
		Removed:  subject == events.SubjectFamilyMemberRemoved,
		FamilyID: familyID,
		UserID:   userID,
		Family:   family,
		User:     user,
		Revision: revision,
		Event:    event,
	}, nil
}

func LogSkip(ctx context.Context, log *slog.Logger, s *Skip) {
	subject := slog.String("subject", string(s.Subject))
	switch s.Reason {
	case SkipBadPayload:
		log.ErrorContext(ctx, "member event: bad payload", subject, slog.String("error", fmt.Sprint(s.Err)))
	case SkipBadFamilyID:
		log.ErrorContext(ctx, "member event: family id is not a uuid", subject)
	case SkipBadUserID:
		log.ErrorContext(ctx, "member event: user id is not a uuid", subject)
	default:
		log.WarnContext(ctx, "member event: revision is not positive, skipped", subject, slog.Int64("revision", s.Revision))
	}
}
