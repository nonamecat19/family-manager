package handler

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/family/db"
)

const (
	roleAdmin  = "admin"
	roleMember = "member"

	invitationPending = "pending"
)

func (h *Handler) enqueueEvent(ctx context.Context, q db.Querier, subject events.Subject, msg proto.Message) error {
	return h.insertOutbox(ctx, q, subject, msg, pgtype.UUID{}, nil)
}

func (h *Handler) enqueueMemberEvent(
	ctx context.Context, q db.Querier, userID pgtype.UUID, subject events.Subject, msg proto.Message,
) error {
	revision, err := q.AllocateMemberEventRevision(ctx, userID)
	if err != nil {
		return fmt.Errorf("allocate member event revision: %w", err)
	}
	switch event := msg.(type) {
	case *familyv1.MemberJoinedEvent:
		event.Revision = revision
		event.MembershipGeneration = revision
	case *familyv1.MemberRemovedEvent:
		event.Revision = revision
		event.MembershipGeneration = revision - 1
	default:
		return fmt.Errorf("unsupported member event %T", msg)
	}
	return h.insertOutbox(ctx, q, subject, msg, userID, &revision)
}

func (h *Handler) insertOutbox(
	ctx context.Context, q db.Querier, subject events.Subject, msg proto.Message,
	userID pgtype.UUID, revision *int64,
) error {
	payload, err := proto.Marshal(msg)
	if err != nil {
		return fmt.Errorf("marshal %s: %w", subject, err)
	}
	if err := q.InsertFamilyOutboxEvent(ctx, db.InsertFamilyOutboxEventParams{
		ID: pgconv.MustUUID(uuid.NewString()), Subject: string(subject), Payload: payload,
		MemberUserID: userID, Revision: revision, TraceParent: events.TraceParent(ctx),
	}); err != nil {
		return fmt.Errorf("insert %s outbox event: %w", subject, err)
	}
	return nil
}

func (h *Handler) timestamp() *timestamppb.Timestamp {
	return timestamppb.New(h.now())
}

func trimmed(s string) string { return strings.TrimSpace(s) }

func roleToProto(role string) familyv1.Role {
	switch role {
	case roleAdmin:
		return familyv1.Role_ROLE_ADMIN
	case roleMember:
		return familyv1.Role_ROLE_MEMBER
	default:
		return familyv1.Role_ROLE_UNSPECIFIED
	}
}

func roleFromProto(role familyv1.Role) string {
	if role == familyv1.Role_ROLE_ADMIN {
		return roleAdmin
	}
	return roleMember
}

func statusToProto(status string) familyv1.InvitationStatus {
	switch status {
	case "pending":
		return familyv1.InvitationStatus_INVITATION_STATUS_PENDING
	case "accepted":
		return familyv1.InvitationStatus_INVITATION_STATUS_ACCEPTED
	case "revoked":
		return familyv1.InvitationStatus_INVITATION_STATUS_REVOKED
	case "expired":
		return familyv1.InvitationStatus_INVITATION_STATUS_EXPIRED
	default:
		return familyv1.InvitationStatus_INVITATION_STATUS_UNSPECIFIED
	}
}

func toProtoFamily(f db.Family) *familyv1.Family {
	return &familyv1.Family{
		Id:          pgconv.UUIDString(f.ID),
		Name:        f.Name,
		OwnerUserId: pgconv.UUIDString(f.OwnerUserID),
		CreatedAt:   pgconv.Timestamp(f.CreatedAt),
		UpdatedAt:   pgconv.Timestamp(f.UpdatedAt),
	}
}

func toProtoMember(m db.FamilyMember, generation int64) *familyv1.Member {
	return &familyv1.Member{
		UserId:               pgconv.UUIDString(m.UserID),
		FamilyId:             pgconv.UUIDString(m.FamilyID),
		DisplayName:          m.DisplayName,
		Email:                m.Email,
		Role:                 roleToProto(m.Role),
		JoinedAt:             pgconv.Timestamp(m.JoinedAt),
		MembershipGeneration: generation,
	}
}

func (h *Handler) protoMembers(ctx context.Context, rows []db.FamilyMember) ([]*familyv1.Member, error) {
	out := make([]*familyv1.Member, 0, len(rows))
	for _, member := range rows {
		generation, err := h.q.GetMemberEventRevision(ctx, member.UserID)
		if err != nil {
			return nil, err
		}
		out = append(out, toProtoMember(member, generation))
	}
	return out, nil
}

func toProtoInvitation(inv db.FamilyInvitation) *familyv1.Invitation {
	return &familyv1.Invitation{
		Id:            pgconv.UUIDString(inv.ID),
		FamilyId:      pgconv.UUIDString(inv.FamilyID),
		InviterUserId: pgconv.UUIDString(inv.InviterUserID),
		Email:         inv.Email,
		Status:        statusToProto(inv.Status),
		ExpiresAt:     pgconv.Timestamp(inv.ExpiresAt),
		CreatedAt:     pgconv.Timestamp(inv.CreatedAt),
	}
}
