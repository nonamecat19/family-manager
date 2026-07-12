package main

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/sdk/go/finance/v1/financev1connect"
	"github.com/nnc/family-manager/services/finance/internal/handler"
	"github.com/nnc/family-manager/services/finance/internal/store"
)

const (
	pinMaxRequestBytes = 1 << 20
	pinProcedure       = financev1connect.FinanceServiceCreateAccountProcedure
	pinField           = "name"
	pinNULMessage      = "text must not contain the NUL character"
)

type pinPinger struct{ err error }

func (p pinPinger) Ping(context.Context) error { return p.err }

func pinLog() *slog.Logger { return slog.New(slog.DiscardHandler) }

func pinB64(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

type pinIssuer struct {
	key      *ecdsa.PrivateKey
	verifier *fmauth.Verifier
}

func newPinIssuer(t *testing.T) *pinIssuer {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	point, err := key.PublicKey.Bytes()
	if err != nil {
		t.Fatal(err)
	}
	jwks := fmt.Sprintf(`{"keys":[{"kty":"EC","crv":"P-256","kid":"pin","x":%q,"y":%q}]}`,
		pinB64(point[1:33]), pinB64(point[33:]))
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, jwks)
	}))
	t.Cleanup(srv.Close)
	verifier, err := fmauth.NewVerifier(fmauth.VerifierConfig{JWKSURL: srv.URL})
	if err != nil {
		t.Fatal(err)
	}
	return &pinIssuer{key: key, verifier: verifier}
}

func (i *pinIssuer) token(t *testing.T, claims map[string]any) string {
	t.Helper()
	payload, err := json.Marshal(claims)
	if err != nil {
		t.Fatal(err)
	}
	input := pinB64([]byte(`{"alg":"ES256","kid":"pin","typ":"JWT"}`)) + "." + pinB64(payload)
	sum := sha256.Sum256([]byte(input))
	r, s, err := ecdsa.Sign(rand.Reader, i.key, sum[:])
	if err != nil {
		t.Fatal(err)
	}
	sig := make([]byte, 64)
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	return input + "." + pinB64(sig)
}

func (i *pinIssuer) userToken(t *testing.T) string {
	return i.token(t, map[string]any{
		"sub": "00000000-0000-4000-8000-000000000001",
		"exp": time.Now().Add(time.Hour).Unix(),
	})
}

type pinReply struct {
	status  int
	code    string
	message string
}

func pinCall(t *testing.T, h http.Handler, body, token string) pinReply {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, pinProcedure, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	var e struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &e)
	return pinReply{status: rec.Code, code: e.Code, message: e.Message}
}

func pinBody(size int) string {
	prefix := `{"` + pinField + `":"`
	return prefix + strings.Repeat("a", size-len(prefix)-2) + `"}`
}

func pinNULBody() string { return `{"` + pinField + `":"a\u0000b"}` }

func pinGet(t *testing.T, h http.Handler, path string) int {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	return rec.Code
}

func pinHandler() *handler.Handler {
	return handler.New(handler.Options{Log: pinLog(), Tx: store.New(nil)})
}

func pinPublic(_ *testing.T, issuer *pinIssuer, p database.Pinger) http.Handler {
	return publicMux(pinHandler(), issuer.verifier, p, pinLog())
}

func pinInternal(p database.Pinger) http.Handler { return internalMux(pinHandler(), p, pinLog()) }

func pinListeners(t *testing.T) map[string]http.Handler {
	return map[string]http.Handler{
		"public":   pinPublic(t, newPinIssuer(t), pinPinger{}),
		"internal": pinInternal(pinPinger{}),
	}
}

func pinProbeListeners(t *testing.T) map[string]func(database.Pinger) http.Handler {
	issuer := newPinIssuer(t)
	return map[string]func(database.Pinger) http.Handler{
		"public":   func(p database.Pinger) http.Handler { return pinPublic(t, issuer, p) },
		"internal": pinInternal,
	}
}

func TestPinWiringInternalNULIsRefusedWithoutAToken(t *testing.T) {
	got := pinCall(t, pinInternal(pinPinger{}), pinNULBody(), "")
	if got.status != http.StatusBadRequest || got.code != "invalid_argument" || got.message != pinNULMessage {
		t.Fatalf("reply = %+v, want 400 invalid_argument from RejectNUL", got)
	}
}

func TestPinWiringProtectedRPCWithoutTokenIsUnauthenticated(t *testing.T) {
	got := pinCall(t, pinPublic(t, newPinIssuer(t), pinPinger{}), pinBody(64), "")
	if got.status != http.StatusUnauthorized || got.code != "unauthenticated" {
		t.Fatalf("reply = %+v, want 401 unauthenticated", got)
	}
}

func TestPinWiringAuthRunsBeforeTheNULCheck(t *testing.T) {
	got := pinCall(t, pinPublic(t, newPinIssuer(t), pinPinger{}), pinNULBody(), "")
	if got.status != http.StatusUnauthorized || got.code != "unauthenticated" {
		t.Fatalf("reply = %+v, want 401 unauthenticated before any NUL refusal", got)
	}
}

func TestPinWiringPublicNULWithAToken(t *testing.T) {
	issuer := newPinIssuer(t)
	got := pinCall(t, pinPublic(t, issuer, pinPinger{}), pinNULBody(), issuer.userToken(t))
	if got.status != http.StatusBadRequest || got.code != "invalid_argument" || got.message != pinNULMessage {
		t.Fatalf("reply = %+v, want 400 invalid_argument from RejectNUL", got)
	}
}

func TestPinWiringMaxRequestBytes(t *testing.T) {
	for name, h := range pinListeners(t) {
		t.Run(name, func(t *testing.T) {
			at := pinCall(t, h, pinBody(pinMaxRequestBytes), "")
			if at.code == "resource_exhausted" {
				t.Fatalf("a body of exactly %d bytes was refused: %+v", pinMaxRequestBytes, at)
			}
			over := pinCall(t, h, pinBody(pinMaxRequestBytes+1), "")
			if over.code != "resource_exhausted" || over.status != http.StatusTooManyRequests {
				t.Fatalf("a body of %d bytes: %+v, want 429 resource_exhausted", pinMaxRequestBytes+1, over)
			}
		})
	}
}

func TestPinWiringProbes(t *testing.T) {
	for name, build := range pinProbeListeners(t) {
		t.Run(name, func(t *testing.T) {
			up := database.NewHealth(pinPinger{})
			h := build(up)
			for _, path := range []string{"/healthz", "/livez", "/readyz"} {
				if got := pinGet(t, h, path); got != http.StatusOK {
					t.Errorf("%s = %d, want 200", path, got)
				}
			}
			up.Drain()
			if got := pinGet(t, h, "/readyz"); got != http.StatusServiceUnavailable {
				t.Errorf("/readyz while draining = %d, want 503", got)
			}
			if got := pinGet(t, h, "/healthz"); got != http.StatusOK {
				t.Errorf("/healthz while draining = %d, want 200", got)
			}
			down := build(database.NewHealth(pinPinger{err: errors.New("db down")}))
			for path, want := range map[string]int{"/healthz": 503, "/readyz": 503, "/livez": 200} {
				if got := pinGet(t, down, path); got != want {
					t.Errorf("%s with the database down = %d, want %d", path, got, want)
				}
			}
		})
	}
}

func TestPinWiringMetrics(t *testing.T) {
	issuer := newPinIssuer(t)
	if got := pinGet(t, pinInternal(pinPinger{}), "/metrics"); got != http.StatusOK {
		t.Errorf("internal /metrics = %d, want 200", got)
	}
	if got := pinGet(t, pinPublic(t, issuer, pinPinger{}), "/metrics"); got != http.StatusNotFound {
		t.Errorf("public /metrics = %d, want 404", got)
	}
}

func TestPinWiringServerSettings(t *testing.T) {
	srv := newServer("18080", http.NotFoundHandler())
	if srv.Addr != ":18080" || srv.ReadHeaderTimeout != 10*time.Second || srv.IdleTimeout != 120*time.Second {
		t.Fatalf("server = addr %q read header %v idle %v", srv.Addr, srv.ReadHeaderTimeout, srv.IdleTimeout)
	}
	if srv.ReadTimeout != 0 || srv.WriteTimeout != 0 || srv.MaxHeaderBytes != 0 {
		t.Fatalf("server = read %v write %v max header %d, want the defaults", srv.ReadTimeout, srv.WriteTimeout, srv.MaxHeaderBytes)
	}
	p := srv.Protocols
	if p == nil || !p.HTTP1() || !p.UnencryptedHTTP2() || p.HTTP2() {
		t.Fatalf("protocols = %v, want HTTP/1 and unencrypted HTTP/2 only", p)
	}
}

func TestPinWiringServesH2CPriorKnowledgeAndHTTP1(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, r.Proto)
	})
	srv := newServer("0", h)
	go func() { _ = srv.Serve(ln) }()
	t.Cleanup(func() { _ = srv.Close() })

	for _, tc := range []struct {
		name  string
		set   func(*http.Protocols)
		major int
	}{
		{"h2c prior knowledge", func(p *http.Protocols) { p.SetUnencryptedHTTP2(true) }, 2},
		{"http/1.1", func(p *http.Protocols) { p.SetHTTP1(true) }, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			protocols := new(http.Protocols)
			tc.set(protocols)
			client := &http.Client{Transport: &http.Transport{Protocols: protocols}, Timeout: 5 * time.Second}
			resp, err := client.Get("http://" + ln.Addr().String() + "/")
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = resp.Body.Close() }()
			if resp.ProtoMajor != tc.major {
				t.Fatalf("proto = %s, want major %d", resp.Proto, tc.major)
			}
		})
	}
}
