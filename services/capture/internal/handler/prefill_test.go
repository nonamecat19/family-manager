package handler

import (
	"context"
	"sort"
	"testing"

	"connectrpc.com/connect"
	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	capturev1 "github.com/nnc/family-manager/sdk/go/capture/v1"
	"github.com/nnc/family-manager/services/capture/db"
)

type prefillQuerier struct {
	*fakeQuerier
	rules       []db.PrefillRule
	listParams  db.ListPrefillRulesParams
	deleteParam db.DeletePrefillRuleParams
	clearParams db.ClearPrefillRulesParams
}

func (q *prefillQuerier) ListPrefillRules(_ context.Context, arg db.ListPrefillRulesParams) ([]db.PrefillRule, error) {
	q.listParams = arg
	rules := make([]db.PrefillRule, 0)
	for _, rule := range q.rules {
		if rule.FamilyID == arg.FamilyID && rule.UserID == arg.UserID {
			rules = append(rules, rule)
		}
	}
	sort.Slice(rules, func(i, j int) bool {
		if rules[i].MatchKind == rules[j].MatchKind {
			return rules[i].MatchValue < rules[j].MatchValue
		}
		return rules[i].MatchKind < rules[j].MatchKind
	})
	return rules, nil
}

func (q *prefillQuerier) DeletePrefillRule(_ context.Context, arg db.DeletePrefillRuleParams) (int64, error) {
	q.deleteParam = arg
	kept := q.rules[:0]
	var deleted int64
	for _, rule := range q.rules {
		if rule.FamilyID == arg.FamilyID && rule.UserID == arg.UserID && rule.MatchKind == arg.MatchKind && rule.MatchValue == arg.MatchValue {
			deleted++
			continue
		}
		kept = append(kept, rule)
	}
	q.rules = kept
	return deleted, nil
}

func (q *prefillQuerier) ClearPrefillRules(_ context.Context, arg db.ClearPrefillRulesParams) (int64, error) {
	q.clearParams = arg
	kept := q.rules[:0]
	var deleted int64
	for _, rule := range q.rules {
		if rule.FamilyID == arg.FamilyID && rule.UserID == arg.UserID {
			deleted++
			continue
		}
		kept = append(kept, rule)
	}
	q.rules = kept
	return deleted, nil
}

func TestPrefillRuleManagementIsScopedToCallerMember(t *testing.T) {
	familyID := pgconv.MustUUID(testFamilyID)
	memberAID := pgconv.MustUUID(testMemberAID)
	memberBID := pgconv.MustUUID(testMemberBID)
	q := &prefillQuerier{
		fakeQuerier: newFakeQuerier(),
		rules: []db.PrefillRule{
			{FamilyID: familyID, UserID: memberAID, MatchKind: "merchant", MatchValue: "Market"},
			{FamilyID: familyID, UserID: memberAID, MatchKind: "card_hint", MatchValue: "1234"},
			{FamilyID: familyID, UserID: memberBID, MatchKind: "merchant", MatchValue: "Market"},
		},
	}
	h := New(Options{Queries: q})
	ctx := prefillContext(testMemberAID)

	listed, err := h.ListPrefillRules(ctx, connect.NewRequest(&capturev1.ListPrefillRulesRequest{}))
	if err != nil {
		t.Fatalf("ListPrefillRules: %v", err)
	}
	if len(listed.Msg.Rules) != 2 {
		t.Fatalf("member A list has %d rules, want 2", len(listed.Msg.Rules))
	}
	if q.listParams.FamilyID != familyID || q.listParams.UserID != memberAID {
		t.Fatalf("list scope = %s/%s, want %s/%s", pgconv.UUIDString(q.listParams.FamilyID), pgconv.UUIDString(q.listParams.UserID), testFamilyID, testMemberAID)
	}
	if listed.Msg.Rules[0].MatchKind != capturev1.PrefillMatchKind_PREFILL_MATCH_KIND_CARD_HINT || listed.Msg.Rules[1].MatchKind != capturev1.PrefillMatchKind_PREFILL_MATCH_KIND_MERCHANT {
		t.Fatalf("listed rule kinds are not mapped and ordered: %+v", listed.Msg.Rules)
	}

	if _, err := h.DeletePrefillRule(ctx, connect.NewRequest(&capturev1.DeletePrefillRuleRequest{
		MatchKind:  capturev1.PrefillMatchKind_PREFILL_MATCH_KIND_MERCHANT,
		MatchValue: "Market",
	})); err != nil {
		t.Fatalf("DeletePrefillRule: %v", err)
	}
	if q.deleteParam.FamilyID != familyID || q.deleteParam.UserID != memberAID || q.deleteParam.MatchKind != "merchant" || q.deleteParam.MatchValue != "Market" {
		t.Fatalf("delete scope/selector = %+v", q.deleteParam)
	}
	if len(q.rules) != 2 || q.rules[1].UserID != memberBID {
		t.Fatalf("member B rule was affected by member A delete: %+v", q.rules)
	}

	if _, err := h.ClearPrefillRules(ctx, connect.NewRequest(&capturev1.ClearPrefillRulesRequest{})); err != nil {
		t.Fatalf("ClearPrefillRules: %v", err)
	}
	if q.clearParams.FamilyID != familyID || q.clearParams.UserID != memberAID {
		t.Fatalf("clear scope = %s/%s, want %s/%s", pgconv.UUIDString(q.clearParams.FamilyID), pgconv.UUIDString(q.clearParams.UserID), testFamilyID, testMemberAID)
	}
	if len(q.rules) != 1 || q.rules[0].UserID != memberBID {
		t.Fatalf("member B rule was affected by member A clear: %+v", q.rules)
	}
}

func TestPrefillRuleHandlersRequireCallerMembership(t *testing.T) {
	h := New(Options{Queries: &prefillQuerier{fakeQuerier: newFakeQuerier()}})
	tests := []struct {
		name string
		call func(context.Context) error
	}{
		{
			name: "list",
			call: func(ctx context.Context) error {
				_, err := h.ListPrefillRules(ctx, connect.NewRequest(&capturev1.ListPrefillRulesRequest{}))
				return err
			},
		},
		{
			name: "delete",
			call: func(ctx context.Context) error {
				_, err := h.DeletePrefillRule(ctx, connect.NewRequest(&capturev1.DeletePrefillRuleRequest{
					MatchKind:  capturev1.PrefillMatchKind_PREFILL_MATCH_KIND_MERCHANT,
					MatchValue: "Market",
				}))
				return err
			},
		},
		{
			name: "clear",
			call: func(ctx context.Context) error {
				_, err := h.ClearPrefillRules(ctx, connect.NewRequest(&capturev1.ClearPrefillRulesRequest{}))
				return err
			},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if err := tt.call(context.Background()); err == nil {
				t.Fatal("expected unauthenticated caller to be rejected")
			}
			if err := tt.call(fmauth.WithClaims(context.Background(), &fmauth.Claims{UserID: testMemberAID})); err == nil {
				t.Fatal("expected caller without family membership to be rejected")
			}
		})
	}
}

func TestDeletePrefillRuleValidatesSelector(t *testing.T) {
	h := New(Options{Queries: &prefillQuerier{fakeQuerier: newFakeQuerier()}})
	for _, req := range []*capturev1.DeletePrefillRuleRequest{
		{MatchKind: capturev1.PrefillMatchKind_PREFILL_MATCH_KIND_UNSPECIFIED, MatchValue: "Market"},
		{MatchKind: capturev1.PrefillMatchKind_PREFILL_MATCH_KIND_MERCHANT},
	} {
		_, err := h.DeletePrefillRule(prefillContext(testMemberAID), connect.NewRequest(req))
		if connect.CodeOf(err) != connect.CodeInvalidArgument {
			t.Fatalf("error code = %v, want %v (err %v)", connect.CodeOf(err), connect.CodeInvalidArgument, err)
		}
	}
}

func prefillContext(userID string) context.Context {
	return fmauth.WithClaims(context.Background(), &fmauth.Claims{UserID: userID, FamilyID: testFamilyID})
}
