package handler

import (
	"testing"
	"time"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
	capturev1 "github.com/nnc/family-manager/sdk/go/capture/v1"
)

func wantReason(t *testing.T, err error, code connect.Code, reason string) {
	t.Helper()
	if got, _, _ := rpc.ReasonOf(err); connect.CodeOf(err) != code || got != reason {
		t.Fatalf("error = %v with reason %q, want %v %q", err, got, code, reason)
	}
}

func TestSuggestionRefusalsCarryReasons(t *testing.T) {
	q := newSuggestionQuerier(testMemberAID, suggestionFixture(testSuggestionAID, testMemberAID, "confirmed", time.Now()))
	h, _ := suggestionHandler(q)
	dismiss := func(suggestionID string) error {
		_, err := h.DismissSuggestion(settingsContext(testMemberAID),
			connect.NewRequest(&capturev1.DismissSuggestionRequest{SuggestionId: suggestionID}))
		return err
	}

	wantReason(t, dismiss(testSuggestionAID), connect.CodeFailedPrecondition, rpc.ReasonSuggestionNotPending)
	wantReason(t, dismiss(testSuggestionBID), connect.CodeNotFound, "suggestion_not_found")
}

func TestPackageLimitCarriesAReason(t *testing.T) {
	wantReason(t, validateAllowedPackages(make([]string, 65)), connect.CodeInvalidArgument, rpc.ReasonTooManyPackages)
}
