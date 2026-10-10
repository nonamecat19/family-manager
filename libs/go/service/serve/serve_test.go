package serve

import (
	"bytes"
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

type recorder struct {
	mu     sync.Mutex
	events []string
}

func (r *recorder) add(e string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.events = append(r.events, e)
}

func (r *recorder) list() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return slices.Clone(r.events)
}

func freePort(t *testing.T) string {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	_, port, _ := net.SplitHostPort(l.Addr().String())
	if err := l.Close(); err != nil {
		t.Fatal(err)
	}
	return port
}

func waitServing(t *testing.T, port string) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		conn, err := net.Dial("tcp", net.JoinHostPort("127.0.0.1", port))
		if err == nil {
			_ = conn.Close()
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("nothing listens on %s", port)
}

func logTo(buf *bytes.Buffer) *slog.Logger {
	return slog.New(slog.NewTextHandler(buf, &slog.HandlerOptions{
		ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey {
				return slog.Attr{}
			}
			return a
		},
	}))
}

func ok(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) }

func TestNewServerSettings(t *testing.T) {
	srv := NewServer("8080", http.HandlerFunc(ok))
	if srv.Addr != ":8080" || srv.ReadHeaderTimeout != 10*time.Second || srv.IdleTimeout != 120*time.Second {
		t.Fatalf("addr=%q read header=%v idle=%v", srv.Addr, srv.ReadHeaderTimeout, srv.IdleTimeout)
	}
	if srv.MaxHeaderBytes != 0 || srv.ReadTimeout != 0 || srv.WriteTimeout != 0 {
		t.Fatalf("unexpected limits: header=%d read=%v write=%v", srv.MaxHeaderBytes, srv.ReadTimeout, srv.WriteTimeout)
	}
	if !srv.Protocols.HTTP1() || !srv.Protocols.UnencryptedHTTP2() || srv.Protocols.HTTP2() {
		t.Fatalf("protocols = %v", srv.Protocols)
	}
	if got := NewServer("9090", nil, WithMaxHeaderBytes(16<<10)).MaxHeaderBytes; got != 16<<10 {
		t.Fatalf("max header bytes = %d", got)
	}
}

func TestRunServesHTTP1AndH2CPriorKnowledge(t *testing.T) {
	port := freePort(t)
	srv := NewServer(port, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, r.Proto)
	}))
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		done <- Run(ctx, Options{Listeners: []Listener{{Name: "public", Server: srv}}, Log: slog.New(slog.DiscardHandler)})
	}()
	waitServing(t, port)

	url := "http://127.0.0.1:" + port + "/"
	h2 := &http.Protocols{}
	h2.SetUnencryptedHTTP2(true)
	for name, client := range map[string]*http.Client{
		"HTTP/1.1": {Transport: &http.Transport{}},
		"HTTP/2.0": {Transport: &http.Transport{Protocols: h2}},
	} {
		req, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, url, nil)
		resp, err := client.Do(req)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		body, _ := io.ReadAll(resp.Body)
		_ = resp.Body.Close()
		if string(body) != name {
			t.Fatalf("served %q over %q", name, body)
		}
	}
	cancel()
	if err := <-done; err != nil {
		t.Fatalf("Run = %v", err)
	}
}

func accepts(port string) bool {
	conn, err := net.Dial("tcp", net.JoinHostPort("127.0.0.1", port))
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

func TestRunShutsDownInOrderOnSignal(t *testing.T) {
	rec := &recorder{}
	publicPort, internalPort := freePort(t), freePort(t)
	started := make(chan struct{})
	release := make(chan struct{})
	public := NewServer(publicPort, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		close(started)
		<-release
	}))
	internal := NewServer(internalPort, http.HandlerFunc(ok))
	defer waitClosed(t, publicPort)
	defer waitClosed(t, internalPort)

	var buf bytes.Buffer
	var afterDeadline time.Duration
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		done <- Run(ctx, Options{
			Listeners: []Listener{{Name: "public", Server: public}, {Name: "internal", Server: internal}},
			Log:       logTo(&buf),
			Drain: func() {
				rec.add(fmt.Sprintf("drain public=%v internal=%v", accepts(publicPort), accepts(internalPort)))
			},
			OnListenerError: func() { rec.add("listener error hook") },
			AfterShutdown: []func(context.Context){
				func(ctx context.Context) {
					deadline, _ := ctx.Deadline()
					afterDeadline = time.Until(deadline)
					rec.add(fmt.Sprintf("after relay public=%v internal=%v", accepts(publicPort), accepts(internalPort)))
				},
				func(context.Context) { rec.add("after second") },
			},
		})
	}()
	waitServing(t, publicPort)
	waitServing(t, internalPort)
	go func() {
		req, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, "http://127.0.0.1:"+publicPort+"/", nil)
		if resp, err := http.DefaultClient.Do(req); err == nil {
			_ = resp.Body.Close()
		}
	}()
	<-started
	cancel()

	deadline := time.Now().Add(5 * time.Second)
	for accepts(publicPort) {
		if time.Now().After(deadline) {
			t.Fatal("the public listener was not closed")
		}
		time.Sleep(time.Millisecond)
	}
	if !accepts(internalPort) {
		t.Fatal("the internal listener closed while the public one was still draining")
	}
	resp, err := http.Get("http://127.0.0.1:" + internalPort + "/")
	if err != nil {
		t.Fatalf("internal stopped serving before the public shutdown finished: %v", err)
	}
	_ = resp.Body.Close()
	close(release)

	if err := <-done; err != nil {
		t.Fatalf("Run = %v", err)
	}
	want := []string{"drain public=true internal=true", "after relay public=false internal=false", "after second"}
	if got := rec.list(); !slices.Equal(got, want) {
		t.Fatalf("order = %q, want %q", got, want)
	}
	if afterDeadline <= 8*time.Second || afterDeadline > 10*time.Second {
		t.Fatalf("after-shutdown hooks got %v left, want the 10 s shutdown budget", afterDeadline)
	}
	logs := buf.String()
	for _, line := range []string{
		"level=INFO msg=listening listener=public addr=:" + publicPort + "\n",
		"level=INFO msg=listening listener=internal addr=:" + internalPort + "\n",
		"level=INFO msg=\"shutting down\"\n",
	} {
		if !strings.Contains(logs, line) {
			t.Fatalf("log lacks %q:\n%s", line, logs)
		}
	}
}

func waitClosed(t *testing.T, port string) {
	t.Helper()
	if conn, err := net.Dial("tcp", net.JoinHostPort("127.0.0.1", port)); err == nil {
		_ = conn.Close()
		t.Errorf("port %s still accepts after Run returned", port)
	}
}

func TestRunReturnsTheFirstListenerError(t *testing.T) {
	busy, err := net.Listen("tcp", ":0")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = busy.Close() }()
	_, port, _ := net.SplitHostPort(busy.Addr().String())

	rec := &recorder{}
	good := NewServer(freePort(t), http.HandlerFunc(ok))
	defer func() { _ = good.Close() }()
	err = Run(context.Background(), Options{
		Listeners:       []Listener{{Name: "public", Server: good}, {Name: "internal", Server: NewServer(port, nil)}},
		Log:             slog.New(slog.DiscardHandler),
		Drain:           func() { rec.add("drain") },
		OnListenerError: func() { rec.add("stop and wait") },
		AfterShutdown:   []func(context.Context){func(context.Context) { rec.add("after") }},
	})
	if err == nil || !strings.HasPrefix(err.Error(), "internal listener: listen tcp :"+port+": ") {
		t.Fatalf("Run = %v, want the internal listener's error", err)
	}
	if got := rec.list(); !slices.Equal(got, []string{"stop and wait"}) {
		t.Fatalf("hooks = %q, want only the listener-error hook", got)
	}
}

func TestRunReturnsAnErrorFromTheServiceChannel(t *testing.T) {
	errs := make(chan error, 1)
	boom := errors.New("capture retention worker: boom")
	errs <- boom
	srv := NewServer(freePort(t), http.HandlerFunc(ok))
	defer func() { _ = srv.Close() }()
	err := Run(context.Background(), Options{Listeners: []Listener{{Name: "public", Server: srv}}, Errors: errs})
	if !errors.Is(err, boom) {
		t.Fatalf("Run = %v, want %v", err, boom)
	}
}

func TestRunStopsAtTheFirstShutdownError(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	defer close(release)
	port := freePort(t)
	public := NewServer(port, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		close(started)
		<-release
	}))
	internal := NewServer(freePort(t), http.HandlerFunc(ok))
	defer func() { _ = public.Close(); _ = internal.Close() }()
	rec := &recorder{}
	internal.RegisterOnShutdown(func() { rec.add("shutdown internal") })

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		done <- Run(ctx, Options{
			Listeners:       []Listener{{Name: "public", Server: public}, {Name: "internal", Server: internal}},
			Log:             slog.New(slog.DiscardHandler),
			ShutdownTimeout: 50 * time.Millisecond,
			AfterShutdown:   []func(context.Context){func(context.Context) { rec.add("after") }},
		})
	}()
	waitServing(t, port)
	go func() {
		req, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, "http://127.0.0.1:"+port+"/", nil)
		if resp, err := http.DefaultClient.Do(req); err == nil {
			_ = resp.Body.Close()
		}
	}()
	<-started
	cancel()
	if err := <-done; !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("Run = %v, want the public shutdown's deadline error", err)
	}
	if got := rec.list(); len(got) != 0 {
		t.Fatalf("ran %q after a failed shutdown", got)
	}
}

func TestRunWithoutLogUsesTheDefault(t *testing.T) {
	srv := NewServer(freePort(t), http.HandlerFunc(ok))
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := Run(ctx, Options{Listeners: []Listener{{Name: "public", Server: srv}}}); err != nil {
		t.Fatalf("Run = %v", err)
	}
}

func TestHealthcheck(t *testing.T) {
	healthy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/healthz" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer healthy.Close()
	_, healthyPort, _ := net.SplitHostPort(strings.TrimPrefix(healthy.URL, "http://"))
	failing := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer failing.Close()
	_, failingPort, _ := net.SplitHostPort(strings.TrimPrefix(failing.URL, "http://"))

	var stderr bytes.Buffer
	if code := Healthcheck(&stderr, func() (string, error) { return healthyPort, nil }); code != 0 || stderr.Len() != 0 {
		t.Fatalf("healthy: code=%d stderr=%q", code, stderr.String())
	}
	stderr.Reset()
	if code := Healthcheck(&stderr, func() (string, error) { return "", errors.New("config: FAMILY_DATABASE_URL is required") }); code != 1 ||
		stderr.String() != "healthcheck: config: FAMILY_DATABASE_URL is required\n" {
		t.Fatalf("config error: code=%d stderr=%q", code, stderr.String())
	}
	stderr.Reset()
	want := fmt.Sprintf("healthcheck: probe: http://127.0.0.1:%s/healthz returned 503\n", failingPort)
	if code := Healthcheck(&stderr, func() (string, error) { return failingPort, nil }); code != 1 || stderr.String() != want {
		t.Fatalf("failing: code=%d stderr=%q, want %q", code, stderr.String(), want)
	}
}

func TestHealthcheckFlag(t *testing.T) {
	fs := flag.NewFlagSet("server", flag.ContinueOnError)
	on := HealthcheckFlag(fs)
	if err := fs.Parse([]string{"-healthcheck"}); err != nil {
		t.Fatal(err)
	}
	f := fs.Lookup("healthcheck")
	if !*on || f.Usage != "probe this container's own /healthz over loopback and exit" || f.DefValue != "false" {
		t.Fatalf("flag = %v usage=%q default=%q", *on, f.Usage, f.DefValue)
	}
}

type fakeBus struct {
	mu         sync.Mutex
	ensured    []string
	eventually chan string
	err        error
}

func (b *fakeBus) EnsureStream(_ context.Context, domain string) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.ensured = append(b.ensured, domain)
	return b.err
}

func (b *fakeBus) EnsureStreamEventually(_ context.Context, domain string, _ *slog.Logger) {
	b.eventually <- domain
}

func TestEnsureStream(t *testing.T) {
	var buf bytes.Buffer
	b := &fakeBus{eventually: make(chan string, 1)}
	EnsureStream(context.Background(), b, "", logTo(&buf))
	EnsureStream(context.Background(), b, "recipes", logTo(&buf))
	if !slices.Equal(b.ensured, []string{"recipes"}) || buf.Len() != 0 {
		t.Fatalf("ensured=%q log=%q", b.ensured, buf.String())
	}

	b.err = errors.New("jetstream not ready")
	EnsureStream(context.Background(), b, "family", logTo(&buf))
	select {
	case got := <-b.eventually:
		if got != "family" {
			t.Fatalf("retried %q", got)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no background retry")
	}
	if want := "level=WARN msg=\"ensure stream failed, retrying in background\" error=\"jetstream not ready\"\n"; buf.String() != want {
		t.Fatalf("log = %q, want %q", buf.String(), want)
	}
}

func TestConnectBusWithoutABroker(t *testing.T) {
	ctx := context.Background()
	var buf bytes.Buffer
	bus, err := ConnectBus(ctx, BusConfig{Name: "recipes", Stream: "recipes"}, logTo(&buf))
	if bus != nil || err != nil {
		t.Fatalf("bus=%v err=%v", bus, err)
	}
	if want := "level=WARN msg=\"events disabled\" error=\"events: empty URL\"\n"; buf.String() != want {
		t.Fatalf("log = %q, want %q", buf.String(), want)
	}

	buf.Reset()
	bus, err = ConnectBus(ctx, BusConfig{Name: "capture", Required: true}, logTo(&buf))
	if bus != nil || err == nil || err.Error() != "events: empty URL" || buf.Len() != 0 {
		t.Fatalf("required: bus=%v err=%v log=%q", bus, err, buf.String())
	}

	buf.Reset()
	bus, err = ConnectBus(ctx, BusConfig{Name: "notes", OptionalURL: true}, logTo(&buf))
	if bus != nil || err != nil || buf.String() != "level=WARN msg=\"events disabled: no NATS url\"\n" {
		t.Fatalf("optional: bus=%v err=%v log=%q", bus, err, buf.String())
	}

	bus, err = ConnectBus(ctx, BusConfig{Name: "recipes"}, nil)
	if bus != nil || err != nil {
		t.Fatalf("nil log: bus=%v err=%v", bus, err)
	}
}

func TestConnectBusEnsuresTheStream(t *testing.T) {
	url := os.Getenv("NATS_TEST_URL")
	if url == "" {
		t.Skip("NATS_TEST_URL is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	stream := fmt.Sprintf("servetest%d", time.Now().UnixNano())
	var buf bytes.Buffer
	bus, err := ConnectBus(ctx, BusConfig{URL: url, Name: "serve-test", Stream: stream}, logTo(&buf))
	if err != nil || bus == nil {
		t.Fatalf("bus=%v err=%v", bus, err)
	}
	defer bus.Close()
	if buf.Len() != 0 {
		t.Fatalf("log = %q", buf.String())
	}
	if err := bus.EnsureStream(ctx, stream); err != nil {
		t.Fatalf("stream %s was not created: %v", stream, err)
	}
}
