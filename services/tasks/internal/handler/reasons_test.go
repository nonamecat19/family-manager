package handler

import (
	"testing"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/tasks/internal/gcal"
	"github.com/nnc/family-manager/services/tasks/internal/schedule"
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

func TestInputRefusalsCarryReasons(t *testing.T) {
	_, err := birthdayName(" ")
	wantReason(t, err, connect.CodeInvalidArgument, rpc.ReasonNameRequired)

	_, err = mergeDeadline(schedule.Deadline{}, nil, new("10:00"))
	wantReason(t, err, connect.CodeInvalidArgument, rpc.ReasonDueTimeWithoutDate)

	_, err = mergeDeadline(schedule.Deadline{}, new("tomorrow"), nil)
	wantReason(t, err, connect.CodeInvalidArgument, rpc.ReasonInvalidDeadline)

	params := wantReason(t, checkText("title", "abc", 2), connect.CodeInvalidArgument, rpc.ReasonTextTooLong)
	if params[rpc.ParamField] != "title" || params[rpc.ParamMax] != "2" {
		t.Errorf("params = %v", params)
	}
}

func TestGoogleRefusalsCarryReasons(t *testing.T) {
	connectWith := func(stub *googleSyncStub) error {
		h := newGoogleTestHandler(t, newGoogleStore(), stub, nil)
		_, err := h.ConnectGoogle(ctxOf(sergiy),
			connect.NewRequest(&tasksv1.ConnectGoogleRequest{Code: "server-auth-code"}))
		return err
	}
	wantReason(t, connectWith(&googleSyncStub{}), connect.CodeFailedPrecondition, rpc.ReasonGoogleNotConfigured)

	for want, failure := range map[string]error{
		rpc.ReasonGoogleScopeMissing:         gcal.ErrInsufficientScope,
		rpc.ReasonGoogleOfflineAccessMissing: gcal.ErrMissingRefresh,
	} {
		google := gcal.NewFake()
		google.FailNext = failure
		wantReason(t, connectWith(&googleSyncStub{client: google, box: configuredTestBox(t)}),
			connect.CodeFailedPrecondition, want)
	}
}
