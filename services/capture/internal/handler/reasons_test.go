package handler

import (
	"testing"
	"time"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/libs/go/rpc/rpctest"
	capturev1 "github.com/nnc/family-manager/sdk/go/capture/v1"
)

func TestSuggestionRefusalsCarryReasons(t *testing.T) {
	q := newSuggestionQuerier(testMemberAID, suggestionFixture(testSuggestionAID, testMemberAID, "confirmed", time.Now()))
	h, _ := suggestionHandler(q)
	dismiss := func(suggestionID string) error {
		_, err := h.DismissSuggestion(settingsContext(testMemberAID),
			connect.NewRequest(&capturev1.DismissSuggestionRequest{SuggestionId: suggestionID}))
		return err
	}

	rpctest.WantReason(t, dismiss(testSuggestionAID), connect.CodeFailedPrecondition, rpc.ReasonSuggestionNotPending)
	rpctest.WantReason(t, dismiss(testSuggestionBID), connect.CodeNotFound, "suggestion_not_found")
}

func TestPackageLimitCarriesAReason(t *testing.T) {
	rpctest.WantReason(t, validateAllowedPackages(make([]string, 65)), connect.CodeInvalidArgument, rpc.ReasonTooManyPackages)
}
