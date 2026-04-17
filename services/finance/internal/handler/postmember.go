package handler

import (
	"context"
	"errors"
	"log/slog"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/services/finance/db"
)

func postingMemberKnown(ctx context.Context, q db.Querier, familyID, memberID pgtype.UUID, trusted ...pgtype.UUID) (bool, error) {
	if !memberID.Valid {
		return true, nil
	}
	for _, user := range trusted {
		if user.Valid && user == memberID {
			return true, nil
		}
	}
	_, err := q.GetMember(ctx, db.GetMemberParams{FamilyID: familyID, UserID: memberID})
	if err == nil {
		return true, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return false, err
	}
	_, err = q.GetMemberRevision(ctx, db.GetMemberRevisionParams{FamilyID: familyID, UserID: memberID})
	if err == nil {
		return true, nil
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return false, err
}

func (h *Handler) checkPostingMember(ctx context.Context, familyID, memberID pgtype.UUID, trusted ...pgtype.UUID) error {
	known, err := postingMemberKnown(ctx, h.q, familyID, memberID, trusted...)
	if err != nil {
		return h.internal(ctx, err, "check posting member")
	}
	if !known {
		return rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonMemberNotInFamily,
			errors.New("this entry is recorded for someone outside the family; choose a family member before posting it"), nil)
	}
	return nil
}

func (h *Handler) heldForMember(ctx context.Context, kind string, id, familyID, memberID, createdBy pgtype.UUID) (bool, error) {
	known, err := postingMemberKnown(ctx, h.q, familyID, memberID, createdBy)
	if err != nil {
		return false, err
	}
	if !known {
		h.log.WarnContext(ctx, kind+" not posted: its member is not in the family",
			slog.String(kind+"_id", pgconv.UUIDString(id)),
			slog.String("family_id", pgconv.UUIDString(familyID)),
			slog.String("reason", rpc.ReasonMemberNotInFamily))
	}
	return !known, nil
}
