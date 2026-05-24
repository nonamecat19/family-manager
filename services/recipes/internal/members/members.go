package members

import (
	"context"
	"fmt"
	"log/slog"

	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/recipes/db"
)

type Bus interface {
	Subscribe(ctx context.Context, subject events.Subject, durable string, h events.Handler) (func(), error)
}

type Projection struct {
	q   db.Querier
	log *slog.Logger
}

func New(q db.Querier, log *slog.Logger) *Projection {
	if log == nil {
		log = slog.Default()
	}
	return &Projection{q: q, log: log}
}

func (p *Projection) Subscribe(ctx context.Context, bus Bus) (func(), error) {
	joined, err := bus.Subscribe(ctx, events.SubjectFamilyMemberJoined, "recipes-members-joined", p.Handle)
	if err != nil {
		return nil, err
	}
	removed, err := bus.Subscribe(ctx, events.SubjectFamilyMemberRemoved, "recipes-members-removed", p.Handle)
	if err != nil {
		joined()
		return nil, err
	}
	return func() {
		joined()
		removed()
	}, nil
}

type membershipEvent interface {
	proto.Message
	GetFamilyId() string
	GetUserId() string
	GetRevision() int64
}

func (p *Projection) Handle(ctx context.Context, subject events.Subject, payload []byte) error {
	var ev membershipEvent
	switch subject {
	case events.SubjectFamilyMemberJoined:
		ev = &familyv1.MemberJoinedEvent{}
	case events.SubjectFamilyMemberRemoved:
		ev = &familyv1.MemberRemovedEvent{}
	default:
		return nil
	}
	if err := proto.Unmarshal(payload, ev); err != nil {
		p.log.ErrorContext(ctx, "member event: bad payload",
			slog.String("subject", string(subject)), slog.String("error", err.Error()))
		return nil
	}
	familyID, err := pgconv.UUID(ev.GetFamilyId())
	if err != nil {
		p.log.ErrorContext(ctx, "member event: family id is not a uuid", slog.String("subject", string(subject)))
		return nil
	}
	userID, err := pgconv.UUID(ev.GetUserId())
	if err != nil {
		p.log.ErrorContext(ctx, "member event: user id is not a uuid", slog.String("subject", string(subject)))
		return nil
	}
	if ev.GetRevision() <= 0 {
		p.log.WarnContext(ctx, "member event: revision is not positive, skipped",
			slog.String("subject", string(subject)), slog.Int64("revision", ev.GetRevision()))
		return nil
	}
	if _, err := p.q.ApplyMemberRevision(ctx, db.ApplyMemberRevisionParams{
		FamilyID: familyID,
		UserID:   userID,
		Revision: ev.GetRevision(),
		Removed:  subject == events.SubjectFamilyMemberRemoved,
	}); err != nil {
		return fmt.Errorf("apply member revision: %w", err)
	}
	return nil
}
