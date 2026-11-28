package rpc

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/types/known/emptypb"
)

func TestReasonSurvivesTheWire(t *testing.T) {
	const procedure = "/test.v1.Service/Do"
	handler := connect.NewUnaryHandler(procedure,
		func(context.Context, *connect.Request[emptypb.Empty]) (*connect.Response[emptypb.Empty], error) {
			return nil, NewError(connect.CodeFailedPrecondition, "account_archived",
				errors.New("this account is archived"), map[string]string{"name": "Cash"})
		})
	server := httptest.NewServer(handler)
	defer server.Close()

	for name, option := range map[string]connect.ClientOption{
		"connect": connect.WithClientOptions(),
		"json":    connect.WithProtoJSON(),
		"grpcweb": connect.WithGRPCWeb(),
	} {
		t.Run(name, func(t *testing.T) {
			client := connect.NewClient[emptypb.Empty, emptypb.Empty](http.DefaultClient, server.URL+procedure, option)
			_, err := client.CallUnary(context.Background(), connect.NewRequest(&emptypb.Empty{}))

			if connect.CodeOf(err) != connect.CodeFailedPrecondition {
				t.Fatalf("code = %v", connect.CodeOf(err))
			}
			reason, params, ok := ReasonOf(fmt.Errorf("wrapped: %w", err))
			if !ok || reason != "account_archived" || params["name"] != "Cash" {
				t.Fatalf("ReasonOf = %q %v %v", reason, params, ok)
			}
		})
	}
}

func TestReasonOfWithoutADetail(t *testing.T) {
	for _, err := range []error{nil, errors.New("plain"), connect.NewError(connect.CodeNotFound, errors.New("nope"))} {
		if reason, _, ok := ReasonOf(err); ok {
			t.Fatalf("ReasonOf(%v) = %q, want none", err, reason)
		}
	}
}

func TestParamsAreCopied(t *testing.T) {
	params := map[string]string{"limit": "100"}
	err := NewError(connect.CodeInvalidArgument, "too_many", errors.New("too many"), params)
	params["limit"] = "999"

	if _, got, _ := ReasonOf(err); got["limit"] != "100" {
		t.Fatalf("limit = %q, want 100", got["limit"])
	}
}

func TestInternalCarriesOnlyTheReference(t *testing.T) {
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	ctx := WithRequestID(context.Background(), "req-42")
	for name, err := range map[string]error{
		"internal":  Internal(ctx, log, errors.New("SQLSTATE 42P01"), "list recipes"),
		"recovered": recovered(ctx, log, "SQLSTATE 42P01", "/test.v1.Service/Do"),
	} {
		reason, params, ok := ReasonOf(err)
		if !ok || reason != ReasonInternal || len(params) != 1 || params["ref"] != "req-42" {
			t.Fatalf("%s: ReasonOf = %q %v %v", name, reason, params, ok)
		}
		if !strings.Contains(err.Error(), "ref req-42") || strings.Contains(err.Error(), "SQLSTATE") {
			t.Fatalf("%s: message = %q", name, err.Error())
		}
	}
}
