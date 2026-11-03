package handler

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
	authv1 "github.com/nnc/family-manager/sdk/go/auth/v1"
	"github.com/nnc/family-manager/services/auth/internal/throttle"
)

func wantReason(t *testing.T, err error, code connect.Code, reason string) map[string]string {
	t.Helper()
	got, params, ok := rpc.ReasonOf(err)
	if !ok || connect.CodeOf(err) != code || got != reason {
		t.Fatalf("error = %v with reason %q, want %v %q", err, got, code, reason)
	}
	return params
}

func (f *fixture) loginError(email, pw string) error {
	_, err := f.h.Login(context.Background(),
		connect.NewRequest(&authv1.LoginRequest{Email: email, Password: pw}))
	return err
}

func TestEveryBadCredentialLooksTheSame(t *testing.T) {
	f := newFixture(t)
	f.register(t, "ada@example.test", "correct horse")

	var messages []string
	for _, attempt := range []struct{ email, password string }{
		{"ada@example.test", "wrong password"},
		{"nobody@example.test", "wrong password"},
		{strings.Repeat("a", 400) + "@example.test", "wrong password"},
		{"ada@example.test", strings.Repeat("p", maxPasswordBytes+1)},
	} {
		err := f.loginError(attempt.email, attempt.password)
		params := wantReason(t, err, connect.CodeUnauthenticated, rpc.ReasonInvalidCredentials)
		if len(params) != 0 {
			t.Fatalf("params = %v, want none", params)
		}
		messages = append(messages, err.Error())
	}
	for _, message := range messages[1:] {
		if message != messages[0] {
			t.Fatalf("messages differ: %q", messages)
		}
	}
}

func TestLockoutReasonCarriesNoTimingOrCounts(t *testing.T) {
	f := newFixture(t)
	f.h.throttle = throttle.New(throttle.Params{Threshold: 1, Base: time.Minute, Max: time.Minute, Forget: time.Hour}, nil)
	f.register(t, "ada@example.test", "correct horse")

	for _, email := range []string{"ada@example.test", "nobody@example.test"} {
		wantReason(t, f.loginError(email, "wrong password"), connect.CodeUnauthenticated, rpc.ReasonInvalidCredentials)
		params := wantReason(t, f.loginError(email, "wrong password"),
			connect.CodeResourceExhausted, rpc.ReasonTooManyAttempts)
		if len(params) != 0 {
			t.Fatalf("%s: params = %v, want none", email, params)
		}
	}
}

func TestDeadRefreshTokenReadsAsAnExpiredSession(t *testing.T) {
	f := newFixture(t)
	_, err := f.h.Refresh(context.Background(),
		connect.NewRequest(&authv1.RefreshRequest{RefreshToken: "unknown"}))
	wantReason(t, err, connect.CodeUnauthenticated, rpc.ReasonSessionExpired)
}

func TestRegistrationRefusalsCarryReasons(t *testing.T) {
	f := newFixture(t)
	f.register(t, "ada@example.test", "correct horse")
	register := func(email, pw, name string) error {
		_, err := f.h.Register(context.Background(),
			connect.NewRequest(&authv1.RegisterRequest{Email: email, Password: pw, Name: name}))
		return err
	}

	wantReason(t, register("nobody", "correct horse", ""), connect.CodeInvalidArgument, rpc.ReasonInvalidEmail)
	params := wantReason(t, register("bob@example.test", "short", ""),
		connect.CodeInvalidArgument, rpc.ReasonPasswordTooShort)
	if params["min"] != strconv.Itoa(minPasswordLength) {
		t.Errorf("params = %v", params)
	}
	wantReason(t, register("bob@example.test", strings.Repeat("p", maxPasswordBytes+1), ""),
		connect.CodeInvalidArgument, rpc.ReasonPasswordTooLong)
	wantReason(t, register("bob@example.test", "correct horse", strings.Repeat("я", maxNameLength+1)),
		connect.CodeInvalidArgument, rpc.ReasonTextTooLong)

	params = wantReason(t, register("ada@example.test", "correct horse", ""),
		connect.CodeAlreadyExists, rpc.ReasonRegistrationFailed)
	if len(params) != 0 {
		t.Errorf("params = %v, want none", params)
	}
}

func TestLinkRefusalsCarryReasons(t *testing.T) {
	f := newFixture(t)
	ada := f.register(t, "ada@example.test", "correct horse")
	bob := f.register(t, "bob@example.test", "battery staple")
	if _, err := f.redeem(t, f.linkToken(t, ada), "4242"); err != nil {
		t.Fatalf("redeem: %v", err)
	}

	_, err := f.redeem(t, f.linkToken(t, bob), "4242")
	wantReason(t, err, connect.CodeAlreadyExists, rpc.ReasonIdentityTaken)

	_, err = f.redeem(t, "unknown", "5555")
	wantReason(t, err, connect.CodeUnauthenticated, rpc.ReasonInvalidLinkToken)

	_, err = f.h.Unlink(asUser(bob), connect.NewRequest(&authv1.UnlinkRequest{
		Provider: "telegram", ExternalId: "4242",
	}))
	wantReason(t, err, connect.CodeNotFound, rpc.ReasonIdentityNotLinked)
}

func TestDeviceLoginRefusalsCarryReasons(t *testing.T) {
	f := newFixture(t)
	userID := f.register(t, "ada@example.test", "correct horse")
	wantReason(t, f.approve(userID, "BCDF-GHJK"), connect.CodeNotFound, rpc.ReasonInvalidCode)

	_, err := f.h.callerChain(context.Background(), http.Header{})
	wantReason(t, err, connect.CodeUnauthenticated, rpc.ReasonSessionExpired)
}
