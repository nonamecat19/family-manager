package handler

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"connectrpc.com/connect"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/nnc/family-manager/libs/go/rpc"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/family/db"
)

type Handler struct {
	q             db.Querier
	tx            Tx
	log           *slog.Logger
	invitationTTL time.Duration
	now           func() time.Time
}

type Tx interface {
	InTx(ctx context.Context, fn func(q db.Querier) error) error
}

type Options struct {
	Queries       db.Querier
	Tx            Tx
	Log           *slog.Logger
	InvitationTTL time.Duration
	Now           func() time.Time
}

func New(opts Options) *Handler {
	h := &Handler{
		q:             opts.Queries,
		tx:            opts.Tx,
		log:           opts.Log,
		invitationTTL: opts.InvitationTTL,
		now:           opts.Now,
	}
	if h.log == nil {
		h.log = slog.Default()
	}
	if h.invitationTTL == 0 {
		h.invitationTTL = 7 * 24 * time.Hour
	}
	if h.now == nil {
		h.now = time.Now
	}
	if h.tx == nil {
		h.tx = withoutTx{h.q}
	}
	return h
}

func (h *Handler) CreateFamily(
	ctx context.Context, req *connect.Request[familyv1.CreateFamilyRequest],
) (*connect.Response[familyv1.CreateFamilyResponse], error) {
	claims, err := fmauth.Require(ctx)
	if err != nil {
		return nil, err
	}
	name, err := requiredName(req.Msg.GetName())
	if err != nil {
		return nil, err
	}

	if _, err := h.q.GetMembership(ctx, pgconv.MustUUID(claims.UserID)); err == nil {
		return nil, alreadyInFamily()
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return nil, h.internal(ctx, err, "check membership")
	}

	ownerID, err := pgconv.UUID(claims.UserID)
	if err != nil {
		return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("bad user id: %w", err))
	}

	var (
		fam    db.Family
		member db.FamilyMember
	)
	if err := h.tx.InTx(ctx, func(q db.Querier) error {
		var err error
		fam, err = q.CreateFamily(ctx, db.CreateFamilyParams{Name: name, OwnerUserID: ownerID})
		if err != nil {
			return h.internal(ctx, err, "create family")
		}
		member, err = q.AddMember(ctx, db.AddMemberParams{
			FamilyID:    fam.ID,
			UserID:      ownerID,
			DisplayName: claims.Email,
			Email:       claims.Email,
			Role:        roleAdmin,
		})
		if isUniqueViolation(err) {
			return alreadyInFamily()
		}
		if err != nil {
			return h.internal(ctx, err, "add owner as member")
		}
		if err := h.enqueueMemberEvent(ctx, q, member.UserID, events.SubjectFamilyMemberJoined,
			&familyv1.MemberJoinedEvent{
				FamilyId: pgconv.UUIDString(fam.ID), UserId: pgconv.UUIDString(member.UserID),
				Role: roleToProto(member.Role), OccurredAt: h.timestamp(),
			}); err != nil {
			return h.internal(ctx, err, "enqueue family member joined")
		}
		return nil
	}); err != nil {
		return nil, h.txError(ctx, err)
	}

	return connect.NewResponse(&familyv1.CreateFamilyResponse{Family: toProtoFamily(fam)}), nil
}

func (h *Handler) GetFamily(
	ctx context.Context, req *connect.Request[familyv1.GetFamilyRequest],
) (*connect.Response[familyv1.GetFamilyResponse], error) {
	claims, err := fmauth.Require(ctx)
	if err != nil {
		return nil, err
	}

	familyID := req.Msg.GetFamilyId()
	membership, err := h.membershipOf(ctx, claims.UserID)
	if err != nil {
		return nil, err
	}
	if familyID != "" && familyID != pgconv.UUIDString(membership.FamilyID) {
		return nil, rpc.NewError(connect.CodePermissionDenied, rpc.ReasonWrongFamily, errors.New("not your family"), nil)
	}

	fam, err := h.q.GetFamily(ctx, membership.FamilyID)
	if err != nil {
		return nil, h.internal(ctx, err, "get family")
	}
	members, err := h.q.ListMembers(ctx, membership.FamilyID)
	if err != nil {
		return nil, h.internal(ctx, err, "list members")
	}
	protoMembers, err := h.protoMembers(ctx, members)
	if err != nil {
		return nil, h.internal(ctx, err, "get members generation")
	}

	return connect.NewResponse(&familyv1.GetFamilyResponse{
		Family:  toProtoFamily(fam),
		Members: protoMembers,
	}), nil
}

func (h *Handler) UpdateFamily(
	ctx context.Context, req *connect.Request[familyv1.UpdateFamilyRequest],
) (*connect.Response[familyv1.UpdateFamilyResponse], error) {
	membership, err := h.requireAdmin(ctx, req.Msg.GetFamilyId())
	if err != nil {
		return nil, err
	}
	name, err := requiredName(req.Msg.GetName())
	if err != nil {
		return nil, err
	}

	fam, err := h.q.UpdateFamily(ctx, db.UpdateFamilyParams{ID: membership.FamilyID, Name: name})
	if err != nil {
		return nil, h.internal(ctx, err, "update family")
	}
	return connect.NewResponse(&familyv1.UpdateFamilyResponse{Family: toProtoFamily(fam)}), nil
}

func (h *Handler) ListMembers(
	ctx context.Context, req *connect.Request[familyv1.ListMembersRequest],
) (*connect.Response[familyv1.ListMembersResponse], error) {
	membership, err := h.requireMember(ctx, req.Msg.GetFamilyId())
	if err != nil {
		return nil, err
	}
	members, err := h.q.ListMembers(ctx, membership.FamilyID)
	if err != nil {
		return nil, h.internal(ctx, err, "list members")
	}
	out, err := h.protoMembers(ctx, members)
	if err != nil {
		return nil, h.internal(ctx, err, "get members generation")
	}
	return connect.NewResponse(&familyv1.ListMembersResponse{Members: out}), nil
}

func (h *Handler) RemoveMember(
	ctx context.Context, req *connect.Request[familyv1.RemoveMemberRequest],
) (*connect.Response[familyv1.RemoveMemberResponse], error) {
	claims, err := fmauth.Require(ctx)
	if err != nil {
		return nil, err
	}
	membership, err := h.requireAdmin(ctx, req.Msg.GetFamilyId())
	if err != nil {
		return nil, err
	}

	target := req.Msg.GetUserId()
	if target == claims.UserID {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonCannotRemoveSelf,
			errors.New("use LeaveFamily to remove yourself"), nil)
	}

	targetID, err := pgconv.UUID(target)
	if err != nil {
		return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("bad user id: %w", err))
	}

	if err := h.tx.InTx(ctx, func(q db.Querier) error {
		if _, err := q.LockFamily(ctx, membership.FamilyID); err != nil {
			return h.internal(ctx, err, "lock family")
		}
		requester, err := q.GetMember(ctx, db.GetMemberParams{
			FamilyID: membership.FamilyID, UserID: membership.UserID,
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return rpc.NewError(connect.CodePermissionDenied, rpc.ReasonAdminRequired, errors.New("admin role required"), nil)
			}
			return h.internal(ctx, err, "recheck requester")
		}
		if requester.Role != roleAdmin {
			return rpc.NewError(connect.CodePermissionDenied, rpc.ReasonAdminRequired, errors.New("admin role required"), nil)
		}
		if err := h.requireAnotherAdmin(ctx, q, membership.FamilyID, targetID); err != nil {
			return err
		}
		rows, err := q.RemoveMember(ctx, db.RemoveMemberParams{
			FamilyID: membership.FamilyID, UserID: targetID,
		})
		if err != nil {
			return h.internal(ctx, err, "remove member")
		}
		if rows == 0 {
			return rpc.NotFound("member")
		}
		if err := h.enqueueMemberEvent(ctx, q, targetID, events.SubjectFamilyMemberRemoved,
			&familyv1.MemberRemovedEvent{
				FamilyId: pgconv.UUIDString(membership.FamilyID), UserId: target,
				RemovedByUserId: claims.UserID, OccurredAt: h.timestamp(),
			}); err != nil {
			return h.internal(ctx, err, "enqueue family member removed")
		}
		return nil
	}); err != nil {
		return nil, h.txError(ctx, err)
	}

	return connect.NewResponse(&familyv1.RemoveMemberResponse{}), nil
}

func (h *Handler) LeaveFamily(
	ctx context.Context, req *connect.Request[familyv1.LeaveFamilyRequest],
) (*connect.Response[familyv1.LeaveFamilyResponse], error) {
	claims, err := fmauth.Require(ctx)
	if err != nil {
		return nil, err
	}
	membership, err := h.requireMember(ctx, req.Msg.GetFamilyId())
	if err != nil {
		return nil, err
	}

	if err := h.tx.InTx(ctx, func(q db.Querier) error {
		if _, err := q.LockFamily(ctx, membership.FamilyID); err != nil {
			return h.internal(ctx, err, "lock family")
		}
		if err := h.requireAnotherAdmin(ctx, q, membership.FamilyID, membership.UserID); err != nil {
			return err
		}
		rows, err := q.RemoveMember(ctx, db.RemoveMemberParams{
			FamilyID: membership.FamilyID, UserID: membership.UserID,
		})
		if err != nil {
			return h.internal(ctx, err, "leave family")
		}
		if rows == 0 {
			return rpc.NotFound("member")
		}
		if err := h.enqueueMemberEvent(ctx, q, membership.UserID, events.SubjectFamilyMemberRemoved,
			&familyv1.MemberRemovedEvent{
				FamilyId: pgconv.UUIDString(membership.FamilyID), UserId: claims.UserID,
				RemovedByUserId: claims.UserID, OccurredAt: h.timestamp(),
			}); err != nil {
			return h.internal(ctx, err, "enqueue family member removed")
		}
		return nil
	}); err != nil {
		return nil, h.txError(ctx, err)
	}

	return connect.NewResponse(&familyv1.LeaveFamilyResponse{}), nil
}

func (h *Handler) requireAnotherAdmin(
	ctx context.Context, q db.Querier, familyID, userID pgtype.UUID,
) error {
	member, err := q.GetMember(ctx, db.GetMemberParams{FamilyID: familyID, UserID: userID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return rpc.NotFound("member")
		}
		return h.internal(ctx, err, "load member")
	}
	if member.Role != roleAdmin {
		return nil
	}
	admins, err := q.CountAdmins(ctx, familyID)
	if err != nil {
		return h.internal(ctx, err, "count admins")
	}
	if admins <= 1 {
		return rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonLastAdmin,
			errors.New("promote another admin before removing the last admin"), nil)
	}
	return nil
}

func (h *Handler) InviteMember(
	ctx context.Context, req *connect.Request[familyv1.InviteMemberRequest],
) (*connect.Response[familyv1.InviteMemberResponse], error) {
	claims, err := fmauth.Require(ctx)
	if err != nil {
		return nil, err
	}
	membership, err := h.requireAdmin(ctx, req.Msg.GetFamilyId())
	if err != nil {
		return nil, err
	}

	email := fmauth.NormalizeEmail(req.Msg.GetEmail())
	if !fmauth.LooksLikeEmail(email) {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonInvalidEmail,
			errors.New("a valid email is required"), nil)
	}

	token, hash, err := newInvitationToken()
	if err != nil {
		return nil, h.internal(ctx, err, "generate token")
	}

	var inv db.FamilyInvitation
	if err := h.tx.InTx(ctx, func(q db.Querier) error {
		var err error
		inv, err = q.CreateInvitation(ctx, db.CreateInvitationParams{
			FamilyID: membership.FamilyID, InviterUserID: membership.UserID,
			Email: email, Role: roleFromProto(req.Msg.GetRole()), TokenHash: hash,
			ExpiresAt: pgconv.TimestampFrom(h.now().Add(h.invitationTTL)),
		})
		if err != nil {
			return h.internal(ctx, err, "create invitation")
		}
		if err := h.enqueueEvent(ctx, q, events.SubjectFamilyMemberInvited, &familyv1.MemberInvitedEvent{
			FamilyId: pgconv.UUIDString(inv.FamilyID), InvitationId: pgconv.UUIDString(inv.ID),
			InviterUserId: claims.UserID, Email: email, OccurredAt: h.timestamp(),
		}); err != nil {
			return h.internal(ctx, err, "enqueue family invitation")
		}
		return nil
	}); err != nil {
		return nil, h.txError(ctx, err)
	}

	return connect.NewResponse(&familyv1.InviteMemberResponse{
		Invitation: toProtoInvitation(inv),
		Token:      token,
	}), nil
}

func (h *Handler) AcceptInvitation(
	ctx context.Context, req *connect.Request[familyv1.AcceptInvitationRequest],
) (*connect.Response[familyv1.AcceptInvitationResponse], error) {
	claims, err := fmauth.Require(ctx)
	if err != nil {
		return nil, err
	}
	token := trimmed(req.Msg.GetToken())
	if token == "" {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonInvitationTokenRequired, errors.New("token is required"), nil)
	}

	inv, err := h.q.GetInvitationByTokenHash(ctx, hashToken(token))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, rpc.NotFound("invitation")
		}
		return nil, h.internal(ctx, err, "get invitation")
	}
	if inv.Status != invitationPending {
		return nil, rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonInvitationNotPending,
			fmt.Errorf("invitation is %s", inv.Status), nil)
	}
	if inv.ExpiresAt.Valid && !inv.ExpiresAt.Time.After(h.now()) {
		return nil, rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonInvitationExpired, errors.New("invitation expired"), nil)
	}

	if _, err := h.q.GetMembership(ctx, pgconv.MustUUID(claims.UserID)); err == nil {
		return nil, alreadyInFamily()
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return nil, h.internal(ctx, err, "check membership")
	}

	userID, err := pgconv.UUID(claims.UserID)
	if err != nil {
		return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("bad user id: %w", err))
	}

	var member db.FamilyMember
	if err := h.tx.InTx(ctx, func(q db.Querier) error {
		if _, err := q.MarkInvitationAccepted(ctx, db.MarkInvitationAcceptedParams{
			ID: inv.ID, AcceptedBy: userID,
		}); errors.Is(err, pgx.ErrNoRows) {
			return rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonInvitationNotPending,
				errors.New("invitation is no longer pending"), nil)
		} else if err != nil {
			return h.internal(ctx, err, "mark invitation accepted")
		}
		var err error
		member, err = q.AddMember(ctx, db.AddMemberParams{
			FamilyID:    inv.FamilyID,
			UserID:      userID,
			DisplayName: claims.Email,
			Email:       claims.Email,
			Role:        inv.Role,
		})
		if isUniqueViolation(err) {
			return alreadyInFamily()
		}
		if err != nil {
			return h.internal(ctx, err, "add member")
		}
		if err := h.enqueueMemberEvent(ctx, q, member.UserID, events.SubjectFamilyMemberJoined,
			&familyv1.MemberJoinedEvent{
				FamilyId: pgconv.UUIDString(member.FamilyID), UserId: pgconv.UUIDString(member.UserID),
				Role: roleToProto(member.Role), OccurredAt: h.timestamp(),
			}); err != nil {
			return h.internal(ctx, err, "enqueue family member joined")
		}
		return nil
	}); err != nil {
		return nil, h.txError(ctx, err)
	}

	fam, err := h.q.GetFamily(ctx, inv.FamilyID)
	if err != nil {
		return nil, h.internal(ctx, err, "get family")
	}
	generation, err := h.q.GetMemberEventRevision(ctx, member.UserID)
	if err != nil {
		return nil, h.internal(ctx, err, "get member generation")
	}

	return connect.NewResponse(&familyv1.AcceptInvitationResponse{
		Family: toProtoFamily(fam),
		Member: toProtoMember(member, generation),
	}), nil
}

func (h *Handler) RevokeInvitation(
	ctx context.Context, req *connect.Request[familyv1.RevokeInvitationRequest],
) (*connect.Response[familyv1.RevokeInvitationResponse], error) {
	invID, err := pgconv.UUID(req.Msg.GetInvitationId())
	if err != nil || !invID.Valid {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("invitation_id is required"))
	}

	inv, err := h.q.GetInvitation(ctx, invID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, rpc.NotFound("invitation")
		}
		return nil, h.internal(ctx, err, "get invitation")
	}

	if _, err := h.requireAdmin(ctx, pgconv.UUIDString(inv.FamilyID)); err != nil {
		return nil, err
	}

	rows, err := h.q.MarkInvitationRevoked(ctx, invID)
	if err != nil {
		return nil, h.internal(ctx, err, "revoke invitation")
	}
	if rows == 0 {
		return nil, rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonInvitationNotPending, errors.New("invitation is not pending"), nil)
	}
	return connect.NewResponse(&familyv1.RevokeInvitationResponse{}), nil
}

func (h *Handler) ListInvitations(
	ctx context.Context, req *connect.Request[familyv1.ListInvitationsRequest],
) (*connect.Response[familyv1.ListInvitationsResponse], error) {
	membership, err := h.requireAdmin(ctx, req.Msg.GetFamilyId())
	if err != nil {
		return nil, err
	}
	rows, err := h.q.ListInvitations(ctx, membership.FamilyID)
	if err != nil {
		return nil, h.internal(ctx, err, "list invitations")
	}

	out := make([]*familyv1.Invitation, 0, len(rows))
	for _, inv := range rows {
		out = append(out, toProtoInvitation(inv))
	}
	return connect.NewResponse(&familyv1.ListInvitationsResponse{Invitations: out}), nil
}

func (h *Handler) CheckMembership(
	ctx context.Context, req *connect.Request[familyv1.CheckMembershipRequest],
) (*connect.Response[familyv1.CheckMembershipResponse], error) {
	userID, err := pgconv.UUID(req.Msg.GetUserId())
	if err != nil || !userID.Valid {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("user_id is required"))
	}
	familyID, err := pgconv.UUID(req.Msg.GetFamilyId())
	if err != nil || !familyID.Valid {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("family_id is required"))
	}

	member, err := h.q.GetMember(ctx, db.GetMemberParams{FamilyID: familyID, UserID: userID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return connect.NewResponse(&familyv1.CheckMembershipResponse{IsMember: false}), nil
		}
		return nil, h.internal(ctx, err, "get member")
	}

	return connect.NewResponse(&familyv1.CheckMembershipResponse{
		IsMember: true,
		Role:     roleToProto(member.Role),
	}), nil
}

func (h *Handler) GetUserMembership(
	ctx context.Context, req *connect.Request[familyv1.GetUserMembershipRequest],
) (*connect.Response[familyv1.GetUserMembershipResponse], error) {
	userID, err := pgconv.UUID(req.Msg.GetUserId())
	if err != nil || !userID.Valid {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("user_id is required"))
	}

	member, err := h.q.GetMembership(ctx, userID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return connect.NewResponse(&familyv1.GetUserMembershipResponse{InFamily: false}), nil
		}
		return nil, h.internal(ctx, err, "get membership")
	}
	generation, err := h.q.GetMemberEventRevision(ctx, userID)
	if err != nil {
		return nil, h.internal(ctx, err, "get membership generation")
	}

	return connect.NewResponse(&familyv1.GetUserMembershipResponse{
		InFamily:             true,
		FamilyId:             pgconv.UUIDString(member.FamilyID),
		Role:                 roleToProto(member.Role),
		MembershipGeneration: generation,
	}), nil
}

func (h *Handler) membershipOf(ctx context.Context, userID string) (db.FamilyMember, error) {
	id, err := pgconv.UUID(userID)
	if err != nil || !id.Valid {
		return db.FamilyMember{}, connect.NewError(connect.CodeUnauthenticated,
			errors.New("token has no usable subject"))
	}

	member, err := h.q.GetMembership(ctx, id)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return db.FamilyMember{}, rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonNoFamily,
				errors.New("caller belongs to no family"), nil)
		}
		return db.FamilyMember{}, h.internal(ctx, err, "get membership")
	}
	return member, nil
}

func (h *Handler) requireMember(ctx context.Context, familyID string) (db.FamilyMember, error) {
	claims, err := fmauth.Require(ctx)
	if err != nil {
		return db.FamilyMember{}, err
	}
	member, err := h.membershipOf(ctx, claims.UserID)
	if err != nil {
		return db.FamilyMember{}, err
	}
	if familyID != "" && familyID != pgconv.UUIDString(member.FamilyID) {
		return db.FamilyMember{}, rpc.NewError(connect.CodePermissionDenied, rpc.ReasonWrongFamily,
			errors.New("not your family"), nil)
	}
	return member, nil
}

func (h *Handler) requireAdmin(ctx context.Context, familyID string) (db.FamilyMember, error) {
	member, err := h.requireMember(ctx, familyID)
	if err != nil {
		return db.FamilyMember{}, err
	}
	if member.Role != roleAdmin {
		return db.FamilyMember{}, rpc.NewError(connect.CodePermissionDenied, rpc.ReasonAdminRequired,
			errors.New("admin role required"), nil)
	}
	return member, nil
}

func alreadyInFamily() error {
	return rpc.NewError(connect.CodeAlreadyExists, rpc.ReasonAlreadyInFamily, errors.New("already in a family"), nil)
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func (h *Handler) internal(ctx context.Context, err error, what string) error {
	return rpc.Internal(ctx, h.log, err, what)
}

func (h *Handler) txError(ctx context.Context, err error) error {
	var connectErr *connect.Error
	if errors.As(err, &connectErr) {
		return err
	}
	return h.internal(ctx, err, "run transaction")
}

type withoutTx struct{ q db.Querier }

func (w withoutTx) InTx(_ context.Context, fn func(db.Querier) error) error { return fn(w.q) }

const maxNameRunes = 80

func requiredName(raw string) (string, error) {
	name := trimmed(raw)
	if name == "" {
		return "", rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonNameRequired, errors.New("name is required"), nil)
	}
	if len([]rune(name)) > maxNameRunes {
		return "", rpc.TooLong("name", maxNameRunes,
			fmt.Errorf("name must be at most %d characters", maxNameRunes))
	}
	return name, nil
}

func newInvitationToken() (token, hash string, err error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", "", err
	}
	token = base64.RawURLEncoding.EncodeToString(buf)
	return token, hashToken(token), nil
}

func hashToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}
