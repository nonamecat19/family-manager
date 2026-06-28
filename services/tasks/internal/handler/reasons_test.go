package handler

import (
	"testing"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
)

func wantReason(t *testing.T, err error, code connect.Code, reason string) map[string]string {
	t.Helper()
	got, params, _ := rpc.ReasonOf(err)
	if connect.CodeOf(err) != code || got != reason {
		t.Fatalf("error = %v with reason %q, want %v %q", err, got, code, reason)
	}
	return params
}

func TestAccessRefusalsCarryReasons(t *testing.T) {
	wantReason(t, notFound("task"), connect.CodeNotFound, "task_not_found")
	wantReason(t, notFound("Google calendar"), connect.CodeNotFound, "google_calendar_not_found")
	wantReason(t, staleMembership(), connect.CodeFailedPrecondition, rpc.ReasonMembershipStale)
}
