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
	"flag"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/sdk/go/tasks/v1/tasksv1connect"
	"github.com/nnc/family-manager/services/tasks/db"
	"github.com/nnc/family-manager/services/tasks/internal/handler"
	"github.com/nnc/family-manager/services/tasks/internal/schedule"
)

func TestRunMissingConfig(t *testing.T) {
	t.Setenv("TASKS_DATABASE_URL", "")
	if err := run(); err == nil {
		t.Fatal("expected error from missing config, got nil")
	}
}

type dueQuerier struct {
	db.Querier
	reads int
	acks  int
}

func (q *dueQuerier) ListDueReminders(context.Context, db.ListDueRemindersParams) ([]db.TaskReminder, error) {
	q.reads++
	id := pgtype.UUID{Valid: true, Bytes: [16]byte{1}}
	return []db.TaskReminder{{ID: id, ItemID: id, Kind: "birthday"}}, nil
}

func (q *dueQuerier) GetBirthday(context.Context, db.GetBirthdayParams) (db.Birthday, error) {
	return db.Birthday{Name: "x"}, nil
}

func (q *dueQuerier) AckReminder(context.Context, db.AckReminderParams) (int64, error) {
	q.acks++
	return 1, nil
}

func TestRemindersStayQueuedWithoutABus(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	q := &dueQuerier{}
	runReminders(ctx, q, nil, 10*time.Millisecond, slog.New(slog.DiscardHandler))
	if q.reads != 0 || q.acks != 0 {
		t.Fatalf("reads=%d acks=%d, want no work without a bus", q.reads, q.acks)
	}
}

func TestRemindersStayQueuedWhileNATSIsDown(t *testing.T) {
	bus, err := events.Connect(events.Config{URL: "nats://127.0.0.1:1", Name: "tasks-test", RetryOnFailedConnect: true})
	if err != nil {
		t.Fatal(err)
	}
	defer bus.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	q := &dueQuerier{}
	posted, err := schedule.NewReminderPoster(q, bus, time.Now, slog.New(slog.DiscardHandler)).PostDueReminders(ctx)
	if posted != 0 || q.acks != 0 {
		t.Fatalf("posted=%d acks=%d err=%v, want the reminder left queued", posted, q.acks, err)
	}
}

const (
	pinMaxRequestBytes = 1 << 20
	pinProcedure       = tasksv1connect.TasksServiceGetTaskProcedure
	pinField           = "taskId"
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

func (i *pinIssuer) userToken(t *testing.T) string {
	t.Helper()
	payload, err := json.Marshal(map[string]any{
		"sub": "00000000-0000-4000-8000-000000000001",
		"exp": time.Now().Add(time.Hour).Unix(),
	})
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

func pinGet(h http.Handler, path string) int {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	return rec.Code
}

func pinHandler() *handler.Handler { return handler.New(handler.Options{Log: pinLog()}) }

func pinPublic(issuer *pinIssuer, p database.Pinger) http.Handler {
	return publicMux(pinHandler(), issuer.verifier, p, pinLog())
}

func pinInternal(p database.Pinger) http.Handler { return internalMux(pinHandler(), p, pinLog()) }

func TestPinWiringProtectedRPCWithoutTokenIsUnauthenticated(t *testing.T) {
	got := pinCall(t, pinPublic(newPinIssuer(t), pinPinger{}), pinBody(64), "")
	if got.status != http.StatusUnauthorized || got.code != "unauthenticated" {
		t.Fatalf("reply = %+v, want 401 unauthenticated", got)
	}
}

func TestPinWiringAuthRunsBeforeTheNULCheck(t *testing.T) {
	got := pinCall(t, pinPublic(newPinIssuer(t), pinPinger{}), pinNULBody(), "")
	if got.status != http.StatusUnauthorized || got.code != "unauthenticated" {
		t.Fatalf("reply = %+v, want 401 unauthenticated before any NUL refusal", got)
	}
}

func TestPinWiringPublicNULWithAToken(t *testing.T) {
	issuer := newPinIssuer(t)
	got := pinCall(t, pinPublic(issuer, pinPinger{}), pinNULBody(), issuer.userToken(t))
	if got.status != http.StatusBadRequest || got.code != "invalid_argument" || got.message != pinNULMessage {
		t.Fatalf("reply = %+v, want 400 invalid_argument from RejectNUL", got)
	}
}

func TestPinWiringInternalServesTheContractWithoutAuth(t *testing.T) {
	got := pinCall(t, pinInternal(pinPinger{}), pinBody(64), "")
	if got.status != http.StatusUnauthorized || got.code != "unauthenticated" || got.message != "auth: no verified claims on context" {
		t.Fatalf("reply = %+v, want the handler's own 401: the internal listener has no auth interceptor", got)
	}
}

func TestPinWiringInternalNUL(t *testing.T) {
	got := pinCall(t, pinInternal(pinPinger{}), pinNULBody(), "")
	if got.status != http.StatusBadRequest || got.code != "invalid_argument" || got.message != pinNULMessage {
		t.Fatalf("reply = %+v, want 400 invalid_argument from RejectNUL", got)
	}
}

func TestPinWiringMaxRequestBytes(t *testing.T) {
	listeners := map[string]http.Handler{
		"public":   pinPublic(newPinIssuer(t), pinPinger{}),
		"internal": pinInternal(pinPinger{}),
	}
	for name, h := range listeners {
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
	issuer := newPinIssuer(t)
	builds := map[string]func(database.Pinger) http.Handler{
		"public":   func(p database.Pinger) http.Handler { return pinPublic(issuer, p) },
		"internal": pinInternal,
	}
	for name, build := range builds {
		t.Run(name, func(t *testing.T) {
			up := database.NewHealth(pinPinger{})
			h := build(up)
			for _, path := range []string{"/healthz", "/livez", "/readyz"} {
				if got := pinGet(h, path); got != http.StatusOK {
					t.Errorf("%s = %d, want 200", path, got)
				}
			}
			up.Drain()
			if got := pinGet(h, "/readyz"); got != http.StatusServiceUnavailable {
				t.Errorf("/readyz while draining = %d, want 503", got)
			}
			if got := pinGet(h, "/healthz"); got != http.StatusOK {
				t.Errorf("/healthz while draining = %d, want 200", got)
			}
			down := build(database.NewHealth(pinPinger{err: errors.New("db down")}))
			for path, want := range map[string]int{"/healthz": 503, "/readyz": 503, "/livez": 200} {
				if got := pinGet(down, path); got != want {
					t.Errorf("%s with the database down = %d, want %d", path, got, want)
				}
			}
		})
	}
}

func TestPinWiringMetricsOnlyOnTheInternalListener(t *testing.T) {
	if got := pinGet(pinInternal(pinPinger{}), rpc.MetricsPath); got != http.StatusOK {
		t.Errorf("internal %s = %d, want 200", rpc.MetricsPath, got)
	}
	if got := pinGet(pinPublic(newPinIssuer(t), pinPinger{}), rpc.MetricsPath); got != http.StatusNotFound {
		t.Errorf("public %s = %d, want 404", rpc.MetricsPath, got)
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
	srv := newServer("0", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, r.Proto)
	}))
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

func TestPinWiringFlags(t *testing.T) {
	for name, usage := range map[string]string{
		"healthcheck": "probe this container's own /healthz over loopback and exit",
		"migrate":     "apply database migrations and exit",
	} {
		f := flag.Lookup(name)
		if f == nil || f.Usage != usage || f.DefValue != "false" {
			t.Errorf("flag -%s = %+v, want a false bool with usage %q", name, f, usage)
		}
	}
}

func TestPinWiringBusOrNil(t *testing.T) {
	if busOrNil(nil) != nil {
		t.Fatal("busOrNil(nil) must be a nil interface so the handler falls back to its no-op bus")
	}
}

func TestPinHealthcheckRunsMain(t *testing.T) {
	if os.Getenv("TASKS_PIN_MAIN") == "1" {
		main()
		return
	}
	healthy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/healthz" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	t.Cleanup(healthy.Close)
	_, healthyPort, _ := net.SplitHostPort(healthy.Listener.Addr().String())
	closed, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	_, closedPort, _ := net.SplitHostPort(closed.Addr().String())
	_ = closed.Close()

	minimal := []string{
		"TASKS_DATABASE_URL=postgres://pin@db/pin",
		"TASKS_JWKS_URL=http://auth:8080/.well-known/jwks.json",
		"TASKS_FAMILY_ADDR=http://family:9090",
		"TASKS_FAMILY_PUBLIC_ADDR=http://family:8080",
	}
	cases := []struct {
		name   string
		env    []string
		code   int
		stderr string
	}{
		{"healthy", append([]string{"TASKS_HTTP_PORT=" + healthyPort}, minimal...), 0, ""},
		{"nothing listening", append([]string{"TASKS_HTTP_PORT=" + closedPort}, minimal...), 1, "healthcheck: probe: "},
		{"bad config", []string{"TASKS_HTTP_PORT=" + healthyPort}, 1,
			"healthcheck: config: TASKS_DATABASE_URL is required\n"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			cmd := exec.Command(os.Args[0], "-test.run=^TestPinHealthcheckRunsMain$", "-healthcheck")
			env := []string{"TASKS_PIN_MAIN=1"}
			for _, kv := range os.Environ() {
				if !strings.HasPrefix(kv, "TASKS_") {
					env = append(env, kv)
				}
			}
			cmd.Env = append(env, c.env...)
			var stderr strings.Builder
			cmd.Stderr = &stderr
			err := cmd.Run()
			code := 0
			var exit *exec.ExitError
			if errors.As(err, &exit) {
				code = exit.ExitCode()
			} else if err != nil {
				t.Fatal(err)
			}
			if code != c.code || !strings.HasPrefix(stderr.String(), c.stderr) {
				t.Fatalf("exit %d stderr %q, want exit %d stderr starting %q", code, stderr.String(), c.code, c.stderr)
			}
			if c.code == 0 && stderr.Len() != 0 {
				t.Fatalf("stderr = %q, want nothing", stderr.String())
			}
		})
	}
}
