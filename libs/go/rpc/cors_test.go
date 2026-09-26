package rpc

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
)

const webOrigin = "https://app.example.com"

func corsRequest(allowed []string, method, origin, requestMethod string) (*httptest.ResponseRecorder, bool) {
	reached := false
	next := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		reached = true
		w.WriteHeader(http.StatusUnauthorized)
	})
	req := httptest.NewRequest(method, "/family.v1.FamilyService/GetFamily", nil)
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	if requestMethod != "" {
		req.Header.Set("Access-Control-Request-Method", requestMethod)
		req.Header.Set("Access-Control-Request-Headers", "authorization,content-type")
	}
	rec := httptest.NewRecorder()
	CORS(allowed, next).ServeHTTP(rec, req)
	return rec, reached
}

func assertNoCORSHeaders(t *testing.T, rec *httptest.ResponseRecorder) {
	t.Helper()
	for name := range rec.Header() {
		if strings.HasPrefix(name, "Access-Control-") {
			t.Errorf("unexpected header %s: %q", name, rec.Header().Get(name))
		}
	}
}

func TestCORSPreflightAllowed(t *testing.T) {
	allowed := []string{webOrigin, "tauri://localhost", "http://tauri.localhost"}
	for _, origin := range allowed {
		rec, reached := corsRequest(allowed, http.MethodOptions, origin, http.MethodPost)
		if reached {
			t.Errorf("%s: preflight reached the handler", origin)
		}
		if rec.Code != http.StatusNoContent {
			t.Errorf("%s: status = %d", origin, rec.Code)
		}
		want := map[string]string{
			"Access-Control-Allow-Origin":  origin,
			"Access-Control-Allow-Methods": "POST",
			"Access-Control-Allow-Headers": "Authorization, Connect-Protocol-Version, Content-Type, X-Request-Id",
			"Access-Control-Max-Age":       "600",
		}
		for name, value := range want {
			if got := rec.Header().Get(name); got != value {
				t.Errorf("%s: %s = %q, want %q", origin, name, got, value)
			}
		}
		if got := rec.Header().Get("Access-Control-Allow-Credentials"); got != "" {
			t.Errorf("%s: credentials allowed: %q", origin, got)
		}
		if !slices.Contains(rec.Header().Values("Vary"), "Origin") {
			t.Errorf("%s: Vary = %v", origin, rec.Header().Values("Vary"))
		}
	}
}

func TestCORSActualRequestAllowed(t *testing.T) {
	rec, reached := corsRequest([]string{webOrigin}, http.MethodPost, webOrigin, "")
	if !reached || rec.Code != http.StatusUnauthorized {
		t.Fatalf("reached = %v, status = %d", reached, rec.Code)
	}
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != webOrigin {
		t.Errorf("Allow-Origin = %q", got)
	}
	if got := rec.Header().Get("Access-Control-Allow-Credentials"); got != "" {
		t.Errorf("credentials allowed: %q", got)
	}
}

func TestCORSDisallowedOrigin(t *testing.T) {
	origins := []string{
		"https://evil.example.com",
		"https://app.example.com.evil.com",
		"https://sub.app.example.com",
		"http://app.example.com",
		"https://app.example.com:8443",
		"https://APP.example.com",
		"https://app.example.com/",
		"null",
		"",
	}
	for _, origin := range origins {
		rec, reached := corsRequest([]string{webOrigin}, http.MethodOptions, origin, http.MethodPost)
		if !reached {
			t.Errorf("preflight from %q not passed through", origin)
		}
		assertNoCORSHeaders(t, rec)

		rec, reached = corsRequest([]string{webOrigin}, http.MethodPost, origin, "")
		if !reached {
			t.Errorf("request from %q not passed through", origin)
		}
		assertNoCORSHeaders(t, rec)
	}
}

func TestCORSOnlyPost(t *testing.T) {
	for _, method := range []string{http.MethodGet, http.MethodPut, http.MethodDelete} {
		rec, reached := corsRequest([]string{webOrigin}, http.MethodOptions, webOrigin, method)
		if !reached {
			t.Errorf("preflight for %s answered", method)
		}
		assertNoCORSHeaders(t, rec)

		rec, _ = corsRequest([]string{webOrigin}, method, webOrigin, "")
		assertNoCORSHeaders(t, rec)
	}
}

func TestCORSOnlyConnectPaths(t *testing.T) {
	handler := CORS([]string{webOrigin}, http.NotFoundHandler())
	for _, path := range []string{"/healthz", "/livez", "/readyz", MetricsPath, "/.well-known/jwks.json", "/family.v1.FamilyService", "/family.v1.FamilyService/GetFamily/extra"} {
		for _, method := range []string{http.MethodOptions, http.MethodPost} {
			req := httptest.NewRequest(method, path, nil)
			req.Header.Set("Origin", webOrigin)
			req.Header.Set("Access-Control-Request-Method", http.MethodPost)
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			if rec.Code != http.StatusNotFound {
				t.Errorf("%s %s: status = %d, want the handler's own answer", method, path, rec.Code)
			}
			assertNoCORSHeaders(t, rec)
		}
	}
}

func TestCORSEmptyListChangesNothing(t *testing.T) {
	for _, allowed := range [][]string{nil, {}} {
		for _, method := range []string{http.MethodOptions, http.MethodPost} {
			rec, reached := corsRequest(allowed, method, webOrigin, http.MethodPost)
			if !reached || rec.Code != http.StatusUnauthorized {
				t.Errorf("%s: reached = %v, status = %d", method, reached, rec.Code)
			}
			if len(rec.Header()) != 0 {
				t.Errorf("%s: headers = %v", method, rec.Header())
			}
		}
	}
}

func TestParseAllowedOrigins(t *testing.T) {
	for _, raw := range []string{"", "  ", ",", " , "} {
		got, err := ParseAllowedOrigins(raw)
		if err != nil || len(got) != 0 {
			t.Errorf("%q = %v, %v", raw, got, err)
		}
	}

	got, err := ParseAllowedOrigins(" https://app.example.com , tauri://localhost,http://localhost:8081,http://[::1]:3000,")
	want := []string{"https://app.example.com", "tauri://localhost", "http://localhost:8081", "http://[::1]:3000"}
	if err != nil || !slices.Equal(got, want) {
		t.Errorf("got %v, %v", got, err)
	}

	for _, raw := range []string{
		"*",
		"null",
		"https://*.example.com",
		"app.example.com",
		"https://app.example.com/",
		"https://app.example.com/path",
		"https://app.example.com?x=1",
		"https://user@app.example.com",
		"https://APP.example.com",
		"https://app.example.com:443",
		"http://app.example.com:80",
		"https://app.example.com:",
		"https://app.example.com:70000",
		"ftp://app.example.com",
		"https://",
		"https://a.example.com https://b.example.com",
		"https://app.example.com,*",
	} {
		if got, err := ParseAllowedOrigins(raw); err == nil {
			t.Errorf("%q accepted as %v", raw, got)
		}
	}
}
