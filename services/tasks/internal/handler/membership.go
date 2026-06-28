package handler

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/services/tasks/db"
)

var (
	errStaleMembership  = errors.New("membership token is stale or inactive")
	errMembershipBehind = fmt.Errorf("%w: membership state is behind the token", errStaleMembership)
)

func staleMembership() error {
	return rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonMembershipStale, errStaleMembership, nil)
}

func (h *Handler) touchKnownMember(ctx context.Context, c caller) error {
	return h.membershipTx(ctx, c, func(q db.Querier) error {
		return q.TouchKnownMember(ctx, db.TouchKnownMemberParams{
			FamilyID:             c.familyID,
			UserID:               c.userID,
			Email:                c.email,
			MembershipGeneration: c.generation,
		})
	})
}

func (h *Handler) membershipTx(ctx context.Context, c caller, fn func(db.Querier) error) error {
	run := func() error {
		return h.tx.InTx(ctx, func(q db.Querier) error {
			if err := requireActiveMembership(ctx, q, c); err != nil {
				return err
			}
			return fn(q)
		})
	}
	err := run()
	if !errors.Is(err, errMembershipBehind) {
		return err
	}
	if err := h.catchUpMembership(ctx, c); err != nil {
		return err
	}
	return run()
}

func (h *Handler) catchUpMembership(ctx context.Context, c caller) error {
	if h.family == nil {
		return staleMembership()
	}
	m, err := h.family.Membership(ctx, c.user)
	if err != nil {
		h.log.WarnContext(ctx, "verify membership with family", slog.String("error", err.Error()))
		return staleMembership()
	}
	if !m.InFamily || !strings.EqualFold(m.FamilyID, c.family) || m.Generation != c.generation {
		return staleMembership()
	}
	return h.tx.InTx(ctx, func(q db.Querier) error {
		return applyConfirmedMembership(ctx, q, c.familyID, c.userID, m.Generation)
	})
}

func applyConfirmedMembership(ctx context.Context, q db.Querier, familyID, userID pgtype.UUID, generation int64) error {
	if generation <= 0 {
		return nil
	}
	if err := q.EnsureMembershipState(ctx, db.EnsureMembershipStateParams{FamilyID: familyID, UserID: userID}); err != nil {
		return fmt.Errorf("ensure membership state: %w", err)
	}
	state, err := q.GetMembershipStateForUpdate(ctx, db.GetMembershipStateForUpdateParams{FamilyID: familyID, UserID: userID})
	if err != nil {
		return fmt.Errorf("lock membership state: %w", err)
	}
	if generation <= state.Revision || generation <= state.Generation {
		return nil
	}
	if err := q.UpdateMembershipState(ctx, db.UpdateMembershipStateParams{
		FamilyID: familyID, UserID: userID, Revision: state.Revision, Generation: generation, Active: true,
	}); err != nil {
		return fmt.Errorf("update membership state: %w", err)
	}
	return nil
}

func requireActiveMembership(ctx context.Context, q db.Querier, c caller) error {
	return requireActiveUserMembership(ctx, q, c.familyID, c.userID, c.generation)
}

func requireConfirmedMembership(ctx context.Context, q db.Querier, familyID, userID pgtype.UUID, generation int64) error {
	err := requireActiveUserMembership(ctx, q, familyID, userID, generation)
	if !errors.Is(err, errMembershipBehind) {
		return err
	}
	if err := applyConfirmedMembership(ctx, q, familyID, userID, generation); err != nil {
		return err
	}
	return requireActiveUserMembership(ctx, q, familyID, userID, generation)
}

func requireActiveUserMembership(ctx context.Context, q db.Querier, familyID, userID pgtype.UUID, generation int64) error {
	if err := q.EnsureMembershipState(ctx, db.EnsureMembershipStateParams{FamilyID: familyID, UserID: userID}); err != nil {
		return fmt.Errorf("ensure membership state: %w", err)
	}
	state, err := q.GetMembershipStateForUpdate(ctx, db.GetMembershipStateForUpdateParams{FamilyID: familyID, UserID: userID})
	if err != nil {
		return fmt.Errorf("lock membership state: %w", err)
	}
	if generation > state.Generation {
		return rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonMembershipStale, errMembershipBehind, nil)
	}
	if !state.Active || state.Generation != generation {
		return staleMembership()
	}
	return nil
}
