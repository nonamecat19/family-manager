package handler

import (
	"context"
	"errors"

	"connectrpc.com/connect"
	"github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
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
	rules, err := h.q.ListPrefillRules(ctx, db.ListPrefillRulesParams{
		FamilyID: pgconv.MustUUID(familyID),
		UserID:   pgconv.MustUUID(userID),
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
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("match value is required"))
	}
	_, err = h.q.DeletePrefillRule(ctx, db.DeletePrefillRuleParams{
		FamilyID:   pgconv.MustUUID(familyID),
		UserID:     pgconv.MustUUID(userID),
		MatchKind:  matchKind,
		MatchValue: req.Msg.GetMatchValue(),
	})
	if err != nil {
		return nil, h.internal(ctx, err, "delete prefill rule")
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
	_, err = h.q.ClearPrefillRules(ctx, db.ClearPrefillRulesParams{
		FamilyID: pgconv.MustUUID(familyID),
		UserID:   pgconv.MustUUID(userID),
	})
	if err != nil {
		return nil, h.internal(ctx, err, "clear prefill rules")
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
