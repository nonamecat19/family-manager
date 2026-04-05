package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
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

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/rpc"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/sdk/go/notes/v1/notesv1connect"
	"github.com/nnc/family-manager/services/notes/internal/config"
	"github.com/nnc/family-manager/services/notes/internal/handler"
)

type okPinger struct{}

type oneToken struct{}

func (oneToken) Verify(_ context.Context, token string) (*fmauth.Claims, error) {
	if token != "good" {
		return nil, fmauth.ErrInvalidToken
	}
	return &fmauth.Claims{UserID: "0c9a1b2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d", FamilyID: "6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60"}, nil
}

func (okPinger) Ping(context.Context) error { return nil }

func TestRunMissingConfig(t *testing.T) {
	t.Setenv("NOTES_DATABASE_URL", "")
	t.Setenv("NOTES_DB_URL", "postgres://not-jdbc/notes")
	if err := run(); err == nil {
		t.Fatal("expected an error from a bad database URL")
	}
}

func TestPublicMuxServesTheNotesContract(t *testing.T) {
	log := slog.New(slog.DiscardHandler)
	mux := publicMux(handler.New(handler.Options{Log: log}), oneToken{}, okPinger{}, log)
	for token, want := range map[string]int{"": http.StatusUnauthorized, "bad": http.StatusUnauthorized, "good": 0} {
		req := httptest.NewRequest(http.MethodPost, notesv1connect.NotesServiceListNotebooksProcedure, strings.NewReader("{}"))
		req.Header.Set("Content-Type", "application/json")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if want == 0 && (rec.Code == http.StatusUnauthorized || rec.Code == http.StatusNotFound) {
			t.Fatalf("ListNotebooks with token %q = %d %s, want it past auth and routed", token, rec.Code, rec.Body.String())
		}
		if want != 0 && rec.Code != want {
			t.Fatalf("ListNotebooks with token %q = %d %s, want %d", token, rec.Code, rec.Body.String(), want)
		}
	}
	rec := httptest.NewRecorder()
	for _, path := range []string{"/healthz", "/livez", "/readyz"} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		if rec.Code != http.StatusOK {
			t.Errorf("GET %s = %d", path, rec.Code)
		}
	}
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, rpc.MetricsPath, nil))
	if rec.Code == http.StatusOK {
		t.Error("metrics must not be served on the public listener")
	}
}

func TestInternalMuxServesMetricsButNotTheContract(t *testing.T) {
	mux := internalMux(okPinger{})
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, rpc.MetricsPath, nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET %s = %d", rpc.MetricsPath, rec.Code)
	}
	req := httptest.NewRequest(http.MethodPost, notesv1connect.NotesServiceListNotebooksProcedure, strings.NewReader("{}"))
	req.Header.Set("Content-Type", "application/json")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("the internal listener answered a notes procedure with %d", rec.Code)
	}
}

func TestEveryNotesProcedureIsImplemented(t *testing.T) {
	log := slog.New(slog.DiscardHandler)
	mux := publicMux(handler.New(handler.Options{Log: log}), oneToken{}, okPinger{}, log)
	service := notesv1.File_notes_v1_notes_proto.Services().ByName("NotesService")
	if service == nil {
		t.Fatal("notes.v1 declares no NotesService")
	}
	methods := service.Methods()
	if methods.Len() != 35 {
		t.Errorf("NotesService declares %d procedures, want 35", methods.Len())
	}
	for i := range methods.Len() {
		procedure := "/" + string(service.FullName()) + "/" + string(methods.Get(i).Name())
		req := httptest.NewRequest(http.MethodPost, procedure, strings.NewReader("{}"))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer good")
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code == http.StatusNotFound {
			t.Errorf("%s is not routed: %d %s", procedure, rec.Code, rec.Body.String())
			continue
		}
		var body struct {
			Code string `json:"code"`
		}
		if rec.Code != http.StatusOK {
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Errorf("%s answered %d with a body that is not a Connect error: %s", procedure, rec.Code, rec.Body.String())
				continue
			}
		}
		if body.Code == "unimplemented" {
			t.Errorf("%s answers unimplemented", procedure)
		}
	}
}

func TestMalformedBodiesAnswerLikeJava(t *testing.T) {
	log := slog.New(slog.DiscardHandler)
	mux := publicMux(handler.New(handler.Options{Log: log}), oneToken{}, okPinger{}, log)
	cases := []struct {
		contentType string
		body        string
	}{
		{"application/json", "{"},
		{"application/json", "[]"},
		{"application/json; charset=utf-8", `{"blocks": "x"}`},
		{"application/proto", "\x0a\x05a"},
	}
	for _, c := range cases {
		for _, token := range []string{"good", ""} {
			req := httptest.NewRequest(http.MethodPost, notesv1connect.NotesServiceCreateNoteProcedure, strings.NewReader(c.body))
			req.Header.Set("Content-Type", c.contentType)
			if token != "" {
				req.Header.Set("Authorization", "Bearer "+token)
			}
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, req)
			var body struct {
				Code    string            `json:"code"`
				Message string            `json:"message"`
				Details []json.RawMessage `json:"details"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Fatalf("%s %q: %d %s", c.contentType, c.body, rec.Code, rec.Body.String())
			}
			if token == "" {
				if rec.Code != http.StatusUnauthorized || body.Code != "unauthenticated" {
					t.Errorf("%s %q without a token = %d %s, want unauthenticated first", c.contentType, c.body, rec.Code, rec.Body.String())
				}
				continue
			}
			if rec.Code != http.StatusBadRequest || body.Code != "invalid_argument" ||
				body.Message != "the request body does not match this procedure" || len(body.Details) != 0 {
				t.Errorf("%s %q = %d %s", c.contentType, c.body, rec.Code, rec.Body.String())
			}
		}
	}
}

const (
	pinMaxRequestBytes = 12 << 20
	pinMaxHeaderBytes  = 8 << 10
	pinNULMessage      = "text must not contain the NUL character"
)

var pinEnvKeys = []string{
	"NOTES_DATABASE_URL", "NOTES_DB_URL", "NOTES_DB_USER", "NOTES_DB_PASSWORD", "NOTES_DB_MAX_CONNS",
	"NOTES_MIGRATE_MODE", "NOTES_HTTP_PORT", "NOTES_GRPC_PORT", "NOTES_NATS_URL", "NOTES_JWKS_URL",
	"NOTES_ISSUER", "NOTES_AUDIENCE", "NOTES_STORAGE_PROVIDER", "NOTES_STORAGE_ENDPOINT",
	"NOTES_STORAGE_ACCESS_KEY", "NOTES_STORAGE_SECRET_KEY", "NOTES_STORAGE_USE_SSL", "NOTES_STORAGE_BUCKET",
	"NOTES_ATTACHMENTS_BUCKET", "NOTES_STORAGE_PUBLIC_URL", "NOTES_LOG_LEVEL", "NOTES_LOG_JSON",
	"NOTES_CORS_ALLOWED_ORIGINS",
}

func pinCleanEnv(t *testing.T) {
	t.Helper()
	for _, key := range pinEnvKeys {
		t.Setenv(key, "")
	}
	t.Setenv("NOTES_DB_PASSWORD", "pw")
}

type pinPinger struct{ err error }

func (p pinPinger) Ping(context.Context) error { return p.err }

type pinReply struct {
	status  int
	code    string
	message string
}

func pinLog() *slog.Logger { return slog.New(slog.DiscardHandler) }

func pinPublic(p database.Pinger) http.Handler {
	return publicMux(handler.New(handler.Options{Log: pinLog()}), oneToken{}, p, pinLog())
}

func pinCall(t *testing.T, h http.Handler, body, token string) pinReply {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, notesv1connect.NotesServiceGetNoteProcedure, strings.NewReader(body))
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
	prefix := `{"noteId":"`
	return prefix + strings.Repeat("a", size-len(prefix)-2) + `"}`
}

func pinGet(h http.Handler, path string) int {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	return rec.Code
}

func TestPinWiringProtectedRPCWithoutTokenIsUnauthenticated(t *testing.T) {
	got := pinCall(t, pinPublic(pinPinger{}), `{"noteId":"x"}`, "")
	if got.status != http.StatusUnauthorized || got.code != "unauthenticated" {
		t.Fatalf("reply = %+v, want 401 unauthenticated", got)
	}
}

func TestPinWiringAuthRunsBeforeTheNULCheck(t *testing.T) {
	got := pinCall(t, pinPublic(pinPinger{}), `{"noteId":"a\u0000b"}`, "")
	if got.status != http.StatusUnauthorized || got.code != "unauthenticated" {
		t.Fatalf("reply = %+v, want 401 unauthenticated before any NUL refusal", got)
	}
}

func TestPinWiringPublicNULWithAToken(t *testing.T) {
	got := pinCall(t, pinPublic(pinPinger{}), `{"noteId":"a\u0000b"}`, "good")
	if got.status != http.StatusBadRequest || got.code != "invalid_argument" || got.message != pinNULMessage {
		t.Fatalf("reply = %+v, want 400 invalid_argument from RejectNUL", got)
	}
}

func TestPinWiringMaxRequestBytes(t *testing.T) {
	h := pinPublic(pinPinger{})
	at := pinCall(t, h, pinBody(pinMaxRequestBytes), "")
	if at.code == "resource_exhausted" {
		t.Fatalf("a body of exactly %d bytes was refused: %+v", pinMaxRequestBytes, at)
	}
	over := pinCall(t, h, pinBody(pinMaxRequestBytes+1), "")
	if over.code != "resource_exhausted" || over.status != http.StatusTooManyRequests {
		t.Fatalf("a body of %d bytes: %+v, want 429 resource_exhausted", pinMaxRequestBytes+1, over)
	}
}

func TestPinWiringProbes(t *testing.T) {
	builds := map[string]func(database.Pinger) http.Handler{
		"public":   pinPublic,
		"internal": func(p database.Pinger) http.Handler { return internalMux(p) },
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
	if got := pinGet(internalMux(pinPinger{}), rpc.MetricsPath); got != http.StatusOK {
		t.Errorf("internal %s = %d, want 200", rpc.MetricsPath, got)
	}
	if got := pinGet(pinPublic(pinPinger{}), rpc.MetricsPath); got != http.StatusNotFound {
		t.Errorf("public %s = %d, want 404", rpc.MetricsPath, got)
	}
}

func TestPinWiringServerSettings(t *testing.T) {
	srv := newServer("18080", http.NotFoundHandler())
	if srv.Addr != ":18080" || srv.ReadHeaderTimeout != 10*time.Second || srv.IdleTimeout != 120*time.Second {
		t.Fatalf("server = addr %q read header %v idle %v", srv.Addr, srv.ReadHeaderTimeout, srv.IdleTimeout)
	}
	if srv.ReadTimeout != 0 || srv.WriteTimeout != 0 || srv.MaxHeaderBytes != pinMaxHeaderBytes {
		t.Fatalf("server = read %v write %v max header %d, want 0 0 %d", srv.ReadTimeout, srv.WriteTimeout, srv.MaxHeaderBytes, pinMaxHeaderBytes)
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

func TestPinHealthcheckRunsMain(t *testing.T) {
	if os.Getenv("NOTES_PIN_MAIN") == "1" {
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

	cases := []struct {
		name   string
		env    map[string]string
		code   int
		stderr string
	}{
		{"healthy", map[string]string{"NOTES_HTTP_PORT": healthyPort}, 0, ""},
		{"nothing listening", map[string]string{"NOTES_HTTP_PORT": closedPort}, 1, "healthcheck: probe: "},
		{"bad config", map[string]string{"NOTES_HTTP_PORT": healthyPort, "NOTES_DB_PASSWORD": ""}, 1,
			"healthcheck: config: NOTES_DB_PASSWORD is required with NOTES_DB_URL\n"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			cmd := exec.Command(os.Args[0], "-test.run=^TestPinHealthcheckRunsMain$", "-healthcheck")
			env := []string{"NOTES_PIN_MAIN=1", "NOTES_DB_PASSWORD=pw"}
			for _, kv := range os.Environ() {
				if !strings.HasPrefix(kv, "NOTES_") {
					env = append(env, kv)
				}
			}
			for k, v := range c.env {
				env = append(env, k+"="+v)
			}
			cmd.Env = env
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

func TestPinEventsAreOffWithoutANATSURL(t *testing.T) {
	pinCleanEnv(t)
	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	var logged strings.Builder
	log := slog.New(slog.NewTextHandler(&logged, &slog.HandlerOptions{ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
		if a.Key == slog.TimeKey {
			return slog.Attr{}
		}
		return a
	}}))
	stop := startEvents(context.Background(), cfg, nil, log)
	stop()
	if got := logged.String(); got != "level=WARN msg=\"events disabled: no NATS url\"\n" {
		t.Fatalf("log = %q", got)
	}
}

func TestPinConfigErrorText(t *testing.T) {
	cases := []struct {
		name string
		env  map[string]string
		want string
	}{
		{"no password", map[string]string{"NOTES_DB_PASSWORD": ""},
			"config: NOTES_DB_PASSWORD is required with NOTES_DB_URL"},
		{"not jdbc", map[string]string{"NOTES_DB_URL": "postgres://db/notes"},
			"config: NOTES_DB_URL must start with jdbc:postgresql://, or set NOTES_DATABASE_URL"},
		{"jdbc without db", map[string]string{"NOTES_DB_URL": "jdbc:postgresql://db:5432/"},
			"config: NOTES_DB_URL names no database"},
		{"jdbc with user", map[string]string{"NOTES_DB_URL": "jdbc:postgresql://x:y@db/notes"},
			"config: NOTES_DB_URL is not jdbc:postgresql://host[:port]/database[?params]"},
		{"empty user", map[string]string{"NOTES_DB_USER": " "},
			"config: NOTES_DB_USER must not be empty"},
		{"plain not postgres", map[string]string{"NOTES_DATABASE_URL": "mysql://db/notes"},
			"config: NOTES_DATABASE_URL is not a postgres:// URL"},
		{"bad pool", map[string]string{"NOTES_DB_MAX_CONNS": "0"},
			`config: NOTES_DB_MAX_CONNS: database: pool size "0" is not a positive integer`},
		{"bad migrate mode", map[string]string{"NOTES_MIGRATE_MODE": "maybe"},
			`config: NOTES_MIGRATE_MODE: database: migrate mode "maybe" is neither "apply" nor "verify"`},
		{"untrimmed migrate mode", map[string]string{"NOTES_MIGRATE_MODE": " verify "},
			`config: NOTES_MIGRATE_MODE: database: migrate mode " verify " is neither "apply" nor "verify"`},
		{"blank jwks", map[string]string{"NOTES_JWKS_URL": " "},
			"config: NOTES_JWKS_URL is required"},
		{"bad cors", map[string]string{"NOTES_CORS_ALLOWED_ORIGINS": "*"}, "CORS"},
		{"unknown provider", map[string]string{"NOTES_STORAGE_ENDPOINT": "s3:9000", "NOTES_STORAGE_PROVIDER": " GCS "},
			`config: NOTES_STORAGE_PROVIDER "gcs": want minio or r2`},
		{"r2 with public url", map[string]string{"NOTES_STORAGE_ENDPOINT": "x", "NOTES_STORAGE_PROVIDER": "R2", "NOTES_STORAGE_PUBLIC_URL": "https://cdn"},
			"config: NOTES_STORAGE_PUBLIC_URL must be unset with the r2 provider: attachments need a private bucket"},
		{"database before pool", map[string]string{"NOTES_DB_PASSWORD": "", "NOTES_DB_MAX_CONNS": "0"},
			"config: NOTES_DB_PASSWORD is required with NOTES_DB_URL"},
		{"pool before migrate mode", map[string]string{"NOTES_DB_MAX_CONNS": "0", "NOTES_MIGRATE_MODE": "maybe"},
			`config: NOTES_DB_MAX_CONNS: database: pool size "0" is not a positive integer`},
		{"migrate mode before jwks", map[string]string{"NOTES_MIGRATE_MODE": "maybe", "NOTES_JWKS_URL": " "},
			`config: NOTES_MIGRATE_MODE: database: migrate mode "maybe" is neither "apply" nor "verify"`},
		{"jwks before storage", map[string]string{"NOTES_JWKS_URL": " ", "NOTES_STORAGE_ENDPOINT": "s3", "NOTES_STORAGE_PROVIDER": "gcs"},
			"config: NOTES_JWKS_URL is required"},
		{"storage before cors", map[string]string{"NOTES_STORAGE_ENDPOINT": "s3", "NOTES_STORAGE_PROVIDER": "gcs", "NOTES_CORS_ALLOWED_ORIGINS": "*"},
			`config: NOTES_STORAGE_PROVIDER "gcs": want minio or r2`},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			pinCleanEnv(t)
			for k, v := range c.env {
				t.Setenv(k, v)
			}
			_, err := config.Load()
			if err == nil {
				t.Fatalf("Load accepted %v", c.env)
			}
			if c.want == "CORS" {
				if !strings.HasPrefix(err.Error(), "config: NOTES_CORS_ALLOWED_ORIGINS: ") {
					t.Fatalf("error = %q", err)
				}
				return
			}
			if err.Error() != c.want {
				t.Fatalf("error = %q, want %q", err, c.want)
			}
		})
	}
}

func TestPinConfigTrimsOnlyWhatItTrimmedBefore(t *testing.T) {
	pinCleanEnv(t)
	env := map[string]string{
		"NOTES_DB_URL":             " jdbc:postgresql://db:5432/notes ",
		"NOTES_DB_USER":            " u ",
		"NOTES_DB_PASSWORD":        " p ",
		"NOTES_DB_MAX_CONNS":       " 7 ",
		"NOTES_HTTP_PORT":          " 8080 ",
		"NOTES_GRPC_PORT":          " 9090 ",
		"NOTES_NATS_URL":           " nats://n:4222 ",
		"NOTES_JWKS_URL":           " http://a/jwks ",
		"NOTES_ISSUER":             " iss ",
		"NOTES_AUDIENCE":           " aud ",
		"NOTES_LOG_LEVEL":          " debug ",
		"NOTES_STORAGE_PROVIDER":   " MinIO ",
		"NOTES_STORAGE_ENDPOINT":   " s3:9000 ",
		"NOTES_STORAGE_ACCESS_KEY": " ak ",
		"NOTES_STORAGE_SECRET_KEY": " sk ",
		"NOTES_STORAGE_BUCKET":     " b1 ",
		"NOTES_ATTACHMENTS_BUCKET": " b2 ",
		"NOTES_STORAGE_PUBLIC_URL": " http://pub ",
	}
	for k, v := range env {
		t.Setenv(k, v)
	}
	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.DatabaseURL != "postgres://%20u%20:%20p%20@db:5432/notes" {
		t.Errorf("DatabaseURL = %q", cfg.DatabaseURL)
	}
	if cfg.DBMaxConns != 7 || cfg.HTTPPort != " 8080 " || cfg.GRPCPort != " 9090 " || cfg.LogLevel != " debug " {
		t.Errorf("pool %d ports %q %q level %q", cfg.DBMaxConns, cfg.HTTPPort, cfg.GRPCPort, cfg.LogLevel)
	}
	if cfg.NATSURL != "nats://n:4222" || cfg.JWKSURL != "http://a/jwks" || cfg.Issuer != "iss" || cfg.Audience != "aud" {
		t.Errorf("nats %q jwks %q issuer %q audience %q", cfg.NATSURL, cfg.JWKSURL, cfg.Issuer, cfg.Audience)
	}
	want := config.Storage{
		Provider: "minio", Endpoint: "s3:9000", AccessKey: " ak ", SecretKey: " sk ",
		Bucket: "b1", AttachmentsBucket: "b2", PublicURL: "http://pub",
	}
	if cfg.Storage != want {
		t.Errorf("storage = %+v, want %+v", cfg.Storage, want)
	}
}

func TestPinConfigBlankStorageFallsBackToDefaults(t *testing.T) {
	pinCleanEnv(t)
	t.Setenv("NOTES_STORAGE_PROVIDER", " ")
	t.Setenv("NOTES_STORAGE_BUCKET", " ")
	t.Setenv("NOTES_ATTACHMENTS_BUCKET", " ")
	t.Setenv("NOTES_STORAGE_ENDPOINT", "s3:9000")
	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Storage.Provider != "minio" || cfg.Storage.Bucket != "notes" || cfg.Storage.AttachmentsBucket != "notes-attachments" {
		t.Fatalf("storage = %+v", cfg.Storage)
	}
}
