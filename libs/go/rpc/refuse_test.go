package rpc

import (
	"errors"
	"maps"
	"strings"
	"testing"

	"connectrpc.com/connect"
)

func TestInvalidIsAnInvalidArgumentWithoutReason(t *testing.T) {
	err := Invalid("%s is not a uuid: %v", "family_id", errors.New("bad length"))

	var cerr *connect.Error
	if !errors.As(err, &cerr) {
		t.Fatalf("error = %T, want *connect.Error", err)
	}
	if cerr.Code() != connect.CodeInvalidArgument || cerr.Message() != "family_id is not a uuid: bad length" {
		t.Fatalf("error = %v", err)
	}
	if reason, _, ok := ReasonOf(err); ok || reason != "" {
		t.Fatalf("reason = %q, want none", reason)
	}
	if len(cerr.Details()) != 0 {
		t.Fatalf("details = %d, want none", len(cerr.Details()))
	}
}

func TestInvalidWithoutArgsKeepsTheFormatVerbatim(t *testing.T) {
	err := Invalid("name is required")
	if connect.CodeOf(err) != connect.CodeInvalidArgument || err.Error() != "invalid_argument: name is required" {
		t.Fatalf("error = %v", err)
	}
}

func TestRejectCarriesReasonParamsAndMessage(t *testing.T) {
	params := map[string]string{"field": "amount"}
	err := Reject(ReasonAmountNotPositive, params, "%s must be positive, got %d", "amount", -3)

	var cerr *connect.Error
	if !errors.As(err, &cerr) {
		t.Fatalf("error = %T, want *connect.Error", err)
	}
	if cerr.Code() != connect.CodeInvalidArgument || cerr.Message() != "amount must be positive, got -3" {
		t.Fatalf("error = %v", err)
	}
	reason, got, ok := ReasonOf(err)
	if !ok || reason != ReasonAmountNotPositive || !maps.Equal(got, params) {
		t.Fatalf("reason = %q params = %v ok = %v", reason, got, ok)
	}
	params["field"] = "changed"
	if _, again, _ := ReasonOf(err); again["field"] != "amount" {
		t.Fatal("Reject kept a reference to the caller's params")
	}
}

func TestRejectWithNilParams(t *testing.T) {
	err := Reject(ReasonNameRequired, nil, "name is required")
	reason, params, ok := ReasonOf(err)
	if !ok || reason != ReasonNameRequired || len(params) != 0 {
		t.Fatalf("reason = %q params = %v ok = %v", reason, params, ok)
	}
}

func TestRequireRunesCountsRunesNotBytes(t *testing.T) {
	if err := RequireRunes("title", strings.Repeat("ї", 5), 5); err != nil {
		t.Fatalf("five Cyrillic runes over a limit of five: %v", err)
	}
	if err := RequireRunes("title", "", 0); err != nil {
		t.Fatalf("empty value: %v", err)
	}
	if err := RequireRunes("title", string([]byte{0xff, 0xfe}), 2); err != nil {
		t.Fatalf("invalid bytes count one rune each, like len([]rune(s)): %v", err)
	}
}

func TestRequireRunesMatchesTheHandlerCopies(t *testing.T) {
	err := RequireRunes("title", strings.Repeat("ї", 6), 5)

	var cerr *connect.Error
	if !errors.As(err, &cerr) {
		t.Fatalf("error = %T, want *connect.Error", err)
	}
	want := TooLong("title", 5, errors.New("title must be at most 5 characters"))
	if cerr.Code() != want.Code() || cerr.Message() != want.Message() || cerr.Message() != "title must be at most 5 characters" {
		t.Fatalf("error = %v, want %v", cerr, want)
	}
	reason, params, _ := ReasonOf(err)
	if reason != ReasonTextTooLong || params[ParamField] != "title" || params[ParamMax] != "5" || len(params) != 2 {
		t.Fatalf("reason = %q params = %v", reason, params)
	}
}

func TestRequireRunesAgreesWithRuneSliceLength(t *testing.T) {
	for _, s := range []string{"", "abc", "ґуд", "a\xffb", "\xed\xa0\x80", "😀😀"} {
		for max := 0; max <= 6; max++ {
			got := RequireRunes("f", s, max) != nil
			want := len([]rune(s)) > max
			if got != want {
				t.Fatalf("RequireRunes(%q, %d) refused = %v, want %v", s, max, got, want)
			}
		}
	}
}
