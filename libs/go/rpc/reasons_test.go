package rpc

import (
	"errors"
	"testing"

	"connectrpc.com/connect"
)

func TestNotFoundDerivesTheReasonFromTheEntity(t *testing.T) {
	err := NotFound("Google calendar")

	if err.Code() != connect.CodeNotFound || err.Message() != "Google calendar not found" {
		t.Fatalf("error = %v", err)
	}
	if reason, _, _ := ReasonOf(err); reason != "google_calendar_not_found" {
		t.Fatalf("reason = %q", reason)
	}
}

func TestTooLongNamesTheFieldAndLimit(t *testing.T) {
	err := TooLong("name", 80, errors.New("name must be at most 80 characters"))

	reason, params, _ := ReasonOf(err)
	if err.Code() != connect.CodeInvalidArgument || reason != ReasonTextTooLong ||
		params[ParamField] != "name" || params[ParamMax] != "80" {
		t.Fatalf("error = %v, reason = %q, params = %v", err, reason, params)
	}
}
