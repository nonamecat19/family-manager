package rpctest

import (
	"errors"
	"fmt"
	"testing"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
)

type fatal struct{ msg string }

type recordingTB struct{ testing.TB }

func (recordingTB) Helper() {}

func (recordingTB) Fatalf(format string, args ...any) { panic(fatal{fmt.Sprintf(format, args...)}) }

func check(err error, code connect.Code, reason string) (params map[string]string, failure string) {
	defer func() {
		r := recover()
		f, ok := r.(fatal)
		if r != nil && !ok {
			panic(r)
		}
		if ok {
			failure = f.msg
		}
	}()
	return WantReason(recordingTB{}, err, code, reason), ""
}

func TestWantReasonPassesAndReturnsParams(t *testing.T) {
	err := rpc.TooLong("name", 80, errors.New("name must be at most 80 characters"))
	params, failure := check(err, connect.CodeInvalidArgument, rpc.ReasonTextTooLong)
	if failure != "" {
		t.Fatalf("failed: %s", failure)
	}
	if params[rpc.ParamField] != "name" || params[rpc.ParamMax] != "80" {
		t.Fatalf("params = %v", params)
	}
}

func TestWantReasonFailsOnTheWrongCode(t *testing.T) {
	err := rpc.NewError(connect.CodeFailedPrecondition, rpc.ReasonNoFamily, errors.New("no family"), nil)
	_, failure := check(err, connect.CodeInvalidArgument, rpc.ReasonNoFamily)
	want := `error = failed_precondition: no family with reason "no_family", want invalid_argument "no_family"`
	if failure != want {
		t.Fatalf("failure = %q, want %q", failure, want)
	}
}

func TestWantReasonFailsOnTheWrongReason(t *testing.T) {
	err := rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonNameRequired, errors.New("name is required"), nil)
	if _, failure := check(err, connect.CodeInvalidArgument, rpc.ReasonTextTooLong); failure == "" {
		t.Fatal("a different reason passed")
	}
}

func TestWantReasonTreatsAMissingReasonAsEmpty(t *testing.T) {
	err := connect.NewError(connect.CodeInvalidArgument, errors.New("bad"))
	if _, failure := check(err, connect.CodeInvalidArgument, rpc.ReasonNoFamily); failure == "" {
		t.Fatal("an error without a reason passed for no_family")
	}
	params, failure := check(err, connect.CodeInvalidArgument, "")
	if failure != "" || params != nil {
		t.Fatalf("failure = %q params = %v, want a pass with no params", failure, params)
	}
}

func TestWantReasonFailsOnNil(t *testing.T) {
	if _, failure := check(nil, connect.CodeInvalidArgument, rpc.ReasonNoFamily); failure == "" {
		t.Fatal("a nil error passed")
	}
}
