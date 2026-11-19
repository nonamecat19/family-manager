package auth

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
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
	return jwksFor(t, kid, &key.PublicKey)
}

func jwksFor(t *testing.T, kid string, pub *ecdsa.PublicKey) string {
	t.Helper()
	b, err := pub.Bytes()
	if err != nil {
		t.Fatal(err)
	}
	return jwksBody(t, kid, b[1:33], b[33:65])
}

func jwksBody(t *testing.T, kid string, x, y []byte) string {
	t.Helper()
	raw, err := json.Marshal(jwks{Keys: []jwk{{Kty: "EC", Crv: "P-256", Kid: kid, X: base64.RawURLEncoding.EncodeToString(x), Y: base64.RawURLEncoding.EncodeToString(y)}}})
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

const leadingZeroXKeyPEM = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgg392Ic0GBGrm0eaq
OohiCMF7EyEwx1XZeHz9b+6n962hRANCAAQA4ZYX4ADXKtiXvlhVZrHmF/YW1hZC
GpyCZx4bOo+KA667K2HL6dWB/ZcxRwuSC7bzggJKbJhkOa1DmeoQLJtt
-----END PRIVATE KEY-----
`

func leadingZeroXKey(t *testing.T) *ecdsa.PrivateKey {
	t.Helper()
	block, _ := pem.Decode([]byte(leadingZeroXKeyPEM))
	if block == nil {
		t.Fatal("fixture is not PEM")
	}
	parsed, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		t.Fatal(err)
	}
	key, ok := parsed.(*ecdsa.PrivateKey)
	if !ok {
		t.Fatalf("fixture is %T", parsed)
	}
	b, err := key.PublicKey.Bytes()
	if err != nil {
		t.Fatal(err)
	}
	if b[1] != 0 {
		t.Fatal("fixture x has no leading zero byte")
	}
	return key
}

func staticVerifier(t *testing.T, body string) *Verifier {
	t.Helper()
	return verifierFixture(t, verifierTransport(func(*http.Request) (*http.Response, error) { return jwksResponse(body), nil }))
}

func TestVerifierAcceptsPaddedLeadingZeroKey(t *testing.T) {
	key := leadingZeroXKey(t)
	v := staticVerifier(t, jwksFor(t, "lz", &key.PublicKey))
	tok := jwt.NewWithClaims(jwt.SigningMethodES256, jwt.MapClaims{"sub": "u1", "exp": time.Now().Add(time.Minute).Unix()})
	tok.Header["kid"] = "lz"
	signed, err := tok.SignedString(key)
	if err != nil {
		t.Fatal(err)
	}
	claims, err := v.Verify(context.Background(), signed)
	if err != nil {
		t.Fatalf("Verify: %v", err)
	}
	if claims.UserID != "u1" {
		t.Fatalf("UserID = %q", claims.UserID)
	}
}

func TestVerifierRejectsShortCoordinate(t *testing.T) {
	key := leadingZeroXKey(t)
	b, err := key.PublicKey.Bytes()
	if err != nil {
		t.Fatal(err)
	}
	v := staticVerifier(t, jwksBody(t, "short", b[2:33], b[33:65]))
	_, err = v.keyForKID(context.Background(), "short")
	if err == nil || !strings.Contains(err.Error(), "bad coordinate length") {
		t.Fatalf("error = %v, want bad coordinate length", err)
	}
}

func TestVerifierRejectsOffCurvePoint(t *testing.T) {
	x, y := make([]byte, 32), make([]byte, 32)
	x[31], y[31] = 1, 1
	v := staticVerifier(t, jwksBody(t, "off", x, y))
	_, err := v.keyForKID(context.Background(), "off")
	if err == nil || !strings.Contains(err.Error(), "invalid point") {
		t.Fatalf("error = %v, want invalid point", err)
	}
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
