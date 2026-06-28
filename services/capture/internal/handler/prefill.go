package handler

import (
	"context"
	"errors"

	"connectrpc.com/connect"
	"github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
	capturev1 "github.com/nnc/family-manager/sdk/go/capture/v1"
	"github.com/nnc/family-manager/services/capture/db"
)

func (h *Handler) ListPrefillRules(
	ctx context.Context, _ *connect.Request[capturev1.ListPrefillRulesRequest],
) (*connect.Response[capturev1.ListPrefillRulesResponse], error) {
	claims, err := auth.Require(ctx)
	if err != nil {
		return nil, err
	}
	familyID, userID, err := h.membershipOf(ctx, claims.UserID)
	if err != nil {
		return nil, err
	}
	familyUUID, userUUID := pgconv.MustUUID(familyID), pgconv.MustUUID(userID)
	if err := h.ensureMembership(ctx, h.q, familyUUID, userUUID, claims.MembershipGeneration); err != nil {
		return nil, err
	}
	rules, err := h.q.ListPrefillRules(ctx, db.ListPrefillRulesParams{
		FamilyID: familyUUID,
		UserID:   userUUID,
	})
	if err != nil {
		return nil, h.internal(ctx, err, "list prefill rules")
	}
	response := &capturev1.ListPrefillRulesResponse{Rules: make([]*capturev1.PrefillRule, 0, len(rules))}
	for _, rule := range rules {
		response.Rules = append(response.Rules, h.toProtoPrefillRule(rule))
	}
	return connect.NewResponse(response), nil
}

func (h *Handler) DeletePrefillRule(
	ctx context.Context, req *connect.Request[capturev1.DeletePrefillRuleRequest],
) (*connect.Response[capturev1.DeletePrefillRuleResponse], error) {
	claims, err := auth.Require(ctx)
	if err != nil {
		return nil, err
	}
	familyID, userID, err := h.membershipOf(ctx, claims.UserID)
	if err != nil {
		return nil, err
	}
	matchKind, err := prefillMatchKind(req.Msg.GetMatchKind())
	if err != nil {
		return nil, err
	}
	if req.Msg.GetMatchValue() == "" {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonMatchValueRequired, errors.New("match value is required"), nil)
	}
	familyUUID, userUUID := pgconv.MustUUID(familyID), pgconv.MustUUID(userID)
	err = h.tx.InTx(ctx, func(q db.Querier) error {
		if err := h.ensureMembership(ctx, q, familyUUID, userUUID, claims.MembershipGeneration); err != nil {
			return err
		}
		_, err := q.DeletePrefillRule(ctx, db.DeletePrefillRuleParams{
			FamilyID: familyUUID, UserID: userUUID, MatchKind: matchKind, MatchValue: req.Msg.GetMatchValue(),
		})
		if err != nil {
			return h.internal(ctx, err, "delete prefill rule")
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&capturev1.DeletePrefillRuleResponse{}), nil
}

func (h *Handler) ClearPrefillRules(
	ctx context.Context, _ *connect.Request[capturev1.ClearPrefillRulesRequest],
) (*connect.Response[capturev1.ClearPrefillRulesResponse], error) {
	claims, err := auth.Require(ctx)
	if err != nil {
		return nil, err
	}
	familyID, userID, err := h.membershipOf(ctx, claims.UserID)
	if err != nil {
		return nil, err
	}
	familyUUID, userUUID := pgconv.MustUUID(familyID), pgconv.MustUUID(userID)
	err = h.tx.InTx(ctx, func(q db.Querier) error {
		if err := h.ensureMembership(ctx, q, familyUUID, userUUID, claims.MembershipGeneration); err != nil {
			return err
		}
		_, err := q.ClearPrefillRules(ctx, db.ClearPrefillRulesParams{FamilyID: familyUUID, UserID: userUUID})
		if err != nil {
			return h.internal(ctx, err, "clear prefill rules")
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&capturev1.ClearPrefillRulesResponse{}), nil
}

func prefillMatchKind(kind capturev1.PrefillMatchKind) (string, error) {
	switch kind {
	case capturev1.PrefillMatchKind_PREFILL_MATCH_KIND_CARD_HINT:
		return "card_hint", nil
	case capturev1.PrefillMatchKind_PREFILL_MATCH_KIND_MERCHANT:
		return "merchant", nil
	default:
		return "", connect.NewError(connect.CodeInvalidArgument, errors.New("match kind must be card hint or merchant"))
	}
}

func (h *Handler) toProtoPrefillRule(rule db.PrefillRule) *capturev1.PrefillRule {
	kind := capturev1.PrefillMatchKind_PREFILL_MATCH_KIND_UNSPECIFIED
	switch rule.MatchKind {
	case "card_hint":
		kind = capturev1.PrefillMatchKind_PREFILL_MATCH_KIND_CARD_HINT
	case "merchant":
		kind = capturev1.PrefillMatchKind_PREFILL_MATCH_KIND_MERCHANT
	}
	return &capturev1.PrefillRule{
		MatchKind:  kind,
		MatchValue: rule.MatchValue,
		AccountId:  pgconv.UUIDString(rule.AccountID),
		CategoryId: pgconv.UUIDString(rule.CategoryID),
		CreatedAt:  h.timestampFromTimePtr(rule.CreatedAt),
		UpdatedAt:  h.timestampFromTimePtr(rule.UpdatedAt),
	}
}
