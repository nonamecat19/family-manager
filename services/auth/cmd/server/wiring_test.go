package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
	authv1 "github.com/nnc/family-manager/sdk/go/auth/v1"
	"github.com/nnc/family-manager/sdk/go/auth/v1/authv1connect"
	"github.com/nnc/family-manager/services/auth/internal/config"
	"github.com/nnc/family-manager/services/auth/internal/handler"
	"github.com/nnc/family-manager/services/auth/internal/token"
)

const (
	pinAllowedOrigin = "https://app.example.test"
	pinNULMessage    = "text must not contain the NUL character"
)

type pinReply struct {
	status  int
	code    string
	message string
	header  http.Header
}

func pinCall(t *testing.T, h http.Handler, procedure, body, bearer string) pinReply {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, procedure, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	var e struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &e)
	return pinReply{status: rec.Code, code: e.Code, message: e.Message, header: rec.Header()}
}

func pinPreflight(h http.Handler, origin string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodOptions, authv1connect.AuthServiceLoginProcedure, nil)
	req.Header.Set("Origin", origin)
	req.Header.Set("Access-Control-Request-Method", http.MethodPost)
	req.Header.Set("Access-Control-Request-Headers", "content-type")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func pinConfig() *config.Config {
	return &config.Config{
		HTTPPort:           "8080",
		GRPCPort:           "9090",
		CORSAllowedOrigins: []string{pinAllowedOrigin},
	}
}

func pinServers(t *testing.T, h authv1connect.AuthServiceHandler) (*token.Signer, *http.Server, *http.Server) {
	t.Helper()
	signer := testSigner(t)
	public, internal := servers(pinConfig(), h, signer, okPinger{}, nil)
	return signer, public, internal
}

func TestProtectedRPCWithNULAndNoTokenIsUnauthenticated(t *testing.T) {
	_, public, _ := pinServers(t, handler.New(handler.Options{}))

	for procedure, body := range map[string]string{
		authv1connect.AuthServiceCreateLinkTokenProcedure: `{"provider":"tele\u0000gram"}`,
		authv1connect.AuthServiceUnlinkProcedure:          `{"provider":"telegram","externalId":"1\u00002"}`,
	} {
		got := pinCall(t, public.Handler, procedure, body, "")
		if got.status != http.StatusUnauthorized || got.code != "unauthenticated" {
			t.Errorf("%s = %d %q %q, want 401 unauthenticated before the NUL check", procedure, got.status, got.code, got.message)
		}
	}
}

func TestProtectedRPCWithNULAndAValidTokenIsInvalidArgument(t *testing.T) {
	signer, public, _ := pinServers(t, handler.New(handler.Options{}))
	bearer, err := signer.Sign(token.Claims{UserID: "00000000-0000-4000-8000-000000000001"})
	if err != nil {
		t.Fatal(err)
	}

	got := pinCall(t, public.Handler, authv1connect.AuthServiceCreateLinkTokenProcedure,
		`{"provider":"tele\u0000gram"}`, bearer)
	if got.status != http.StatusBadRequest || got.code != "invalid_argument" || got.message != pinNULMessage {
		t.Errorf("CreateLinkToken = %d %q %q, want 400 invalid_argument %q", got.status, got.code, got.message, pinNULMessage)
	}
}

func TestPublicRPCWithNULIsInvalidArgument(t *testing.T) {
	_, public, _ := pinServers(t, handler.New(handler.Options{}))

	for procedure, body := range map[string]string{
		authv1connect.AuthServiceLoginProcedure:    `{"email":"a\u0000@b.co","password":"correct horse"}`,
		authv1connect.AuthServiceRegisterProcedure: `{"email":"a@b.co","password":"correct\u0000horse","name":"A"}`,
	} {
		got := pinCall(t, public.Handler, procedure, body, "")
		if got.status != http.StatusBadRequest || got.code != "invalid_argument" || got.message != pinNULMessage {
			t.Errorf("%s = %d %q %q, want 400 invalid_argument %q", procedure, got.status, got.code, got.message, pinNULMessage)
		}
	}
}

func TestInternalRPCWithNULIsInvalidArgument(t *testing.T) {
	_, _, internal := pinServers(t, handler.New(handler.Options{}))

	got := pinCall(t, internal.Handler, authv1connect.AuthServiceRedeemLinkTokenProcedure,
		`{"token":"t\u0000k","provider":"telegram","externalId":"1"}`, "")
	if got.status != http.StatusBadRequest || got.code != "invalid_argument" || got.message != pinNULMessage {
		t.Errorf("RedeemLinkToken = %d %q %q, want 400 invalid_argument %q", got.status, got.code, got.message, pinNULMessage)
	}
}

func TestPublicListenerAllowsOnlyTheExactAllowlistedOrigin(t *testing.T) {
	_, public, _ := pinServers(t, handler.New(handler.Options{}))

	for _, origin := range []string{
		"https://evil.example.test",
		"https://app.example.test.evil.test",
		"http://app.example.test",
		"https://app.example.test:8443",
		"https://APP.example.test",
		"null",
	} {
		rec := pinPreflight(public.Handler, origin)
		if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
			t.Errorf("preflight from %q got Access-Control-Allow-Origin %q", origin, got)
		}
		if rec.Code == http.StatusNoContent {
			t.Errorf("preflight from %q answered 204", origin)
		}
	}

	rec := pinPreflight(public.Handler, pinAllowedOrigin)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("allowlisted preflight = %d, want 204", rec.Code)
	}
	h := rec.Header()
	if got := h.Get("Access-Control-Allow-Origin"); got != pinAllowedOrigin {
		t.Errorf("Access-Control-Allow-Origin = %q, want %q", got, pinAllowedOrigin)
	}
	if got := h.Get("Access-Control-Allow-Methods"); got != http.MethodPost {
		t.Errorf("Access-Control-Allow-Methods = %q, want POST", got)
	}
	if got := h.Get("Access-Control-Allow-Credentials"); got != "" {
		t.Errorf("Access-Control-Allow-Credentials = %q, want none", got)
	}

	got := pinCall(t, public.Handler, authv1connect.AuthServiceLoginProcedure, `{"email":"a\u0000"}`, "")
	if got.header.Get("Access-Control-Allow-Origin") != "" {
		t.Errorf("a POST without an Origin got Access-Control-Allow-Origin %q", got.header.Get("Access-Control-Allow-Origin"))
	}
}

func TestInternalListenerIsNotCORSWrapped(t *testing.T) {
	_, _, internal := pinServers(t, handler.New(handler.Options{}))

	req := httptest.NewRequest(http.MethodOptions, authv1connect.AuthServiceRedeemLinkTokenProcedure, nil)
	req.Header.Set("Origin", pinAllowedOrigin)
	req.Header.Set("Access-Control-Request-Method", http.MethodPost)
	rec := httptest.NewRecorder()
	internal.Handler.ServeHTTP(rec, req)

	if rec.Code == http.StatusNoContent {
		t.Errorf("internal preflight answered 204")
	}
	for _, name := range []string{"Access-Control-Allow-Origin", "Access-Control-Allow-Methods", "Vary"} {
		if got := rec.Header().Get(name); got != "" {
			t.Errorf("internal preflight set %s = %q", name, got)
		}
	}

	post := httptest.NewRequest(http.MethodPost, authv1connect.AuthServiceRedeemLinkTokenProcedure, strings.NewReader(`{}`))
	post.Header.Set("Content-Type", "application/json")
	post.Header.Set("Origin", pinAllowedOrigin)
	rec = httptest.NewRecorder()
	internal.Handler.ServeHTTP(rec, post)
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Errorf("internal POST set Access-Control-Allow-Origin = %q", got)
	}
}

type panickingHandler struct {
	authv1connect.UnimplementedAuthServiceHandler
}

func (panickingHandler) Login(context.Context, *connect.Request[authv1.LoginRequest]) (*connect.Response[authv1.LoginResponse], error) {
	panic("login exploded")
}

func (panickingHandler) CreateLinkToken(context.Context, *connect.Request[authv1.CreateLinkTokenRequest]) (*connect.Response[authv1.CreateLinkTokenResponse], error) {
	panic("create link token exploded")
}

func (panickingHandler) RedeemLinkToken(context.Context, *connect.Request[authv1.RedeemLinkTokenRequest]) (*connect.Response[authv1.RedeemLinkTokenResponse], error) {
	panic("redeem exploded")
}

func TestPanickingHandlerAnswersInternal(t *testing.T) {
	signer, public, internal := pinServers(t, panickingHandler{})
	bearer, err := signer.Sign(token.Claims{UserID: "00000000-0000-4000-8000-000000000001"})
	if err != nil {
		t.Fatal(err)
	}

	for name, c := range map[string]struct {
		h         http.Handler
		procedure string
		body      string
		bearer    string
	}{
		"public login":           {public.Handler, authv1connect.AuthServiceLoginProcedure, `{"email":"a@b.co","password":"x"}`, ""},
		"public create link":     {public.Handler, authv1connect.AuthServiceCreateLinkTokenProcedure, `{"provider":"telegram"}`, bearer},
		"internal redeem":        {internal.Handler, authv1connect.AuthServiceRedeemLinkTokenProcedure, `{"token":"t","provider":"telegram","externalId":"1"}`, ""},
		"public create no token": {public.Handler, authv1connect.AuthServiceCreateLinkTokenProcedure, `{"provider":"telegram"}`, ""},
	} {
		got := pinCall(t, c.h, c.procedure, c.body, c.bearer)
		want, wantStatus := "internal", http.StatusInternalServerError
		if name == "public create no token" {
			want, wantStatus = "unauthenticated", http.StatusUnauthorized
		}
		if got.status != wantStatus || got.code != want {
			t.Errorf("%s = %d %q %q, want %d %q", name, got.status, got.code, got.message, wantStatus, want)
		}
		if strings.Contains(got.message, "exploded") {
			t.Errorf("%s leaked the panic value: %q", name, got.message)
		}
	}
}

func TestServerSettings(t *testing.T) {
	_, public, internal := pinServers(t, handler.New(handler.Options{}))

	for name, c := range map[string]struct {
		srv  *http.Server
		addr string
	}{
		"public":   {public, ":8080"},
		"internal": {internal, ":9090"},
	} {
		srv := c.srv
		if srv.Addr != c.addr || srv.ReadHeaderTimeout != 10*time.Second || srv.IdleTimeout != 120*time.Second {
			t.Errorf("%s addr=%q read header=%v idle=%v", name, srv.Addr, srv.ReadHeaderTimeout, srv.IdleTimeout)
		}
		if srv.MaxHeaderBytes != 0 || srv.ReadTimeout != 0 || srv.WriteTimeout != 0 {
			t.Errorf("%s limits: header=%d read=%v write=%v", name, srv.MaxHeaderBytes, srv.ReadTimeout, srv.WriteTimeout)
		}
		if !srv.Protocols.HTTP1() || !srv.Protocols.UnencryptedHTTP2() || srv.Protocols.HTTP2() {
			t.Errorf("%s protocols = %v", name, srv.Protocols)
		}
	}

	rec := httptest.NewRecorder()
	public.Handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, rpc.MetricsPath, nil))
	if rec.Code != http.StatusNotFound {
		t.Errorf("public %s = %d, want 404", rpc.MetricsPath, rec.Code)
	}
	rec = httptest.NewRecorder()
	internal.Handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, rpc.MetricsPath, nil))
	if rec.Code != http.StatusOK {
		t.Errorf("internal %s = %d, want 200", rpc.MetricsPath, rec.Code)
	}
	for name, srv := range map[string]*http.Server{"public": public, "internal": internal} {
		for _, path := range []string{"/healthz", "/livez", "/readyz"} {
			rec := httptest.NewRecorder()
			srv.Handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
			if rec.Code != http.StatusOK {
				t.Errorf("%s %s = %d, want 200", name, path, rec.Code)
			}
		}
	}
}
