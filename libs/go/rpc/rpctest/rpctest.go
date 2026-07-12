package rpctest

import (
	"testing"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
)

func WantReason(t testing.TB, err error, code connect.Code, reason string) map[string]string {
	t.Helper()
	got, params, _ := rpc.ReasonOf(err)
	if connect.CodeOf(err) != code || got != reason {
		t.Fatalf("error = %v with reason %q, want %v %q", err, got, code, reason)
	}
	return params
}
