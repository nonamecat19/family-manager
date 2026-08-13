package auth

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

type verifierTransport func(*http.Request) (*http.Response, error)

func (f verifierTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func verifierFixture(t *testing.T, transport http.RoundTripper) *Verifier {
	t.Helper()
	v, err := NewVerifier(VerifierConfig{JWKSURL: "https://auth.test/jwks", HTTPClient: &http.Client{Transport: transport}})
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func testJWKS(t *testing.T, kid string) string {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(jwks{Keys: []jwk{{Kty: "EC", Crv: "P-256", Kid: kid, X: base64.RawURLEncoding.EncodeToString(key.X.Bytes()), Y: base64.RawURLEncoding.EncodeToString(key.Y.Bytes())}}})
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func jwksResponse(body string) *http.Response {
	return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}
}

func TestVerifierBoundsUnknownKeyRefreshes(t *testing.T) {
	body := testJWKS(t, "known")
	var calls atomic.Int32
	v := verifierFixture(t, verifierTransport(func(*http.Request) (*http.Response, error) {
		calls.Add(1)
		return jwksResponse(body), nil
	}))
	for i := range 100 {
		if _, err := v.keyForKID(context.Background(), fmt.Sprintf("unknown-%d", i)); err == nil {
			t.Fatal("unknown key accepted")
		}
	}
	if got := calls.Load(); got != 1 {
		t.Fatalf("JWKS requests = %d, want 1", got)
	}
	if _, err := v.keyForKID(context.Background(), "known"); err != nil {
		t.Fatalf("known key: %v", err)
	}
}

func TestVerifierCoalescesConcurrentColdCache(t *testing.T) {
	body := testJWKS(t, "known")
	var calls atomic.Int32
	v := verifierFixture(t, verifierTransport(func(*http.Request) (*http.Response, error) {
		calls.Add(1)
		return jwksResponse(body), nil
	}))
	var wg sync.WaitGroup
	for range 32 {
		wg.Go(func() {
			if _, err := v.keyForKID(context.Background(), "known"); err != nil {
				t.Errorf("known key: %v", err)
			}
		})
	}
	wg.Wait()
	if got := calls.Load(); got != 1 {
		t.Fatalf("JWKS requests = %d, want 1", got)
	}
}

func TestVerifierBoundsFailedRefreshes(t *testing.T) {
	var calls atomic.Int32
	v := verifierFixture(t, verifierTransport(func(*http.Request) (*http.Response, error) {
		calls.Add(1)
		return nil, errors.New("offline")
	}))
	for range 20 {
		if _, err := v.keyForKID(context.Background(), "known"); err == nil {
			t.Fatal("failed lookup accepted")
		}
	}
	if got := calls.Load(); got != 1 {
		t.Fatalf("JWKS requests = %d, want 1", got)
	}
}

func TestVerifierWaiterHonorsCancellation(t *testing.T) {
	entered, release := make(chan struct{}), make(chan struct{})
	body := testJWKS(t, "known")
	v := verifierFixture(t, verifierTransport(func(r *http.Request) (*http.Response, error) {
		select {
		case <-r.Context().Done():
			return nil, r.Context().Err()
		default:
		}
		close(entered)
		<-release
		return jwksResponse(body), nil
	}))
	done := make(chan struct{})
	go func() { defer close(done); _, _ = v.keyForKID(context.Background(), "known") }()
	<-entered
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, err := v.keyForKID(ctx, "known")
	close(release)
	<-done
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("error = %v, want canceled", err)
	}
}

func TestVerifierRefreshesRotatedKeyAfterCooldown(t *testing.T) {
	body := testJWKS(t, "old")
	v := verifierFixture(t, verifierTransport(func(*http.Request) (*http.Response, error) { return jwksResponse(body), nil }))
	if _, err := v.keyForKID(context.Background(), "old"); err != nil {
		t.Fatal(err)
	}
	body = testJWKS(t, "new")
	v.refreshAt = time.Now().Add(-time.Minute)
	if _, err := v.keyForKID(context.Background(), "new"); err != nil {
		t.Fatalf("rotated key: %v", err)
	}
	if _, ok := v.cachedKey("old"); ok {
		t.Fatal("retired key still cached")
	}
}
