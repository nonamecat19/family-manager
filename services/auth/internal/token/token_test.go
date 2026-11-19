package token

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
)

func testKeyPEM(t *testing.T) string {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatalf("generate key: %v", err)
	}
	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatalf("marshal key: %v", err)
	}
	return string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
}

func testSigner(t *testing.T) *Signer {
	t.Helper()
	s, err := NewSigner(Config{
		PrivateKeyPEM: testKeyPEM(t),
		Issuer:        "family-manager",
		Audience:      "family-manager",
		TTL:           15 * time.Minute,
	})
	if err != nil {
		t.Fatalf("NewSigner: %v", err)
	}
	return s
}

func TestTokenVerifiesWithLibsGoAuth(t *testing.T) {
	signer := testSigner(t)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(signer.JWKS())
	}))
	defer srv.Close()

	verifier, err := fmauth.NewVerifier(fmauth.VerifierConfig{
		JWKSURL:  srv.URL,
		Issuer:   "family-manager",
		Audience: "family-manager",
	})
	if err != nil {
		t.Fatalf("NewVerifier: %v", err)
	}

	signed, err := signer.Sign(Claims{
		UserID: "u1", Email: "a@b.test", FamilyID: "f1", MembershipGeneration: 9,
	})
	if err != nil {
		t.Fatalf("Sign: %v", err)
	}

	claims, err := verifier.Verify(context.Background(), signed)
	if err != nil {
		t.Fatalf("Verify: %v", err)
	}
	if claims.UserID != "u1" || claims.Email != "a@b.test" || claims.FamilyID != "f1" || claims.MembershipGeneration != 9 {
		t.Errorf("claims = %+v", claims)
	}
}

func TestFamilylessTokenHasNoFamilyClaim(t *testing.T) {
	signer := testSigner(t)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(signer.JWKS())
	}))
	defer srv.Close()

	verifier, _ := fmauth.NewVerifier(fmauth.VerifierConfig{JWKSURL: srv.URL})
	signed, err := signer.Sign(Claims{UserID: "u1"})
	if err != nil {
		t.Fatalf("Sign: %v", err)
	}

	claims, err := verifier.Verify(context.Background(), signed)
	if err != nil {
		t.Fatalf("Verify: %v", err)
	}
	if claims.FamilyID != "" {
		t.Errorf("FamilyID = %q, want empty", claims.FamilyID)
	}
}

func TestExpiredTokenIsRejected(t *testing.T) {
	past := time.Now().Add(-2 * time.Hour)
	signer, err := NewSigner(Config{
		PrivateKeyPEM: testKeyPEM(t),
		TTL:           time.Minute,
		Now:           func() time.Time { return past },
	})
	if err != nil {
		t.Fatalf("NewSigner: %v", err)
	}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(signer.JWKS())
	}))
	defer srv.Close()

	verifier, _ := fmauth.NewVerifier(fmauth.VerifierConfig{JWKSURL: srv.URL})
	signed, _ := signer.Sign(Claims{UserID: "u1"})

	if _, err := verifier.Verify(context.Background(), signed); err == nil {
		t.Fatal("an expired token verified")
	}
}

func TestTokenFromAnotherKeyIsRejected(t *testing.T) {
	ours := testSigner(t)
	theirs := testSigner(t)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(ours.JWKS())
	}))
	defer srv.Close()

	verifier, _ := fmauth.NewVerifier(fmauth.VerifierConfig{JWKSURL: srv.URL})
	forged, _ := theirs.Sign(Claims{UserID: "attacker"})

	if _, err := verifier.Verify(context.Background(), forged); err == nil {
		t.Fatal("a token signed by an unknown key verified")
	}
}

func TestIssuerAndAudienceAreEnforced(t *testing.T) {
	signer, err := NewSigner(Config{
		PrivateKeyPEM: testKeyPEM(t), Issuer: "somewhere-else", Audience: "other", TTL: time.Hour,
	})
	if err != nil {
		t.Fatalf("NewSigner: %v", err)
	}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(signer.JWKS())
	}))
	defer srv.Close()

	verifier, _ := fmauth.NewVerifier(fmauth.VerifierConfig{
		JWKSURL: srv.URL, Issuer: "family-manager", Audience: "family-manager",
	})
	signed, _ := signer.Sign(Claims{UserID: "u1"})

	if _, err := verifier.Verify(context.Background(), signed); err == nil {
		t.Fatal("a token from the wrong issuer verified")
	}
}

func TestJWKSCarriesOnlyPublicMaterial(t *testing.T) {
	signer := testSigner(t)
	set := signer.JWKS()

	if len(set.Keys) != 1 {
		t.Fatalf("got %d keys, want 1", len(set.Keys))
	}
	k := set.Keys[0]
	if k.Kty != "EC" || k.Crv != "P-256" || k.Alg != "ES256" || k.Use != "sig" {
		t.Errorf("jwk = %+v", k)
	}
	if k.Kid == "" {
		t.Error("kid is empty; verifiers cannot select a key during rotation")
	}

	raw, err := json.Marshal(set)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	for _, forbidden := range []string{`"d"`, "PRIVATE"} {
		if strings.Contains(string(raw), forbidden) {
			t.Errorf("JWKS contains %s: %s", forbidden, raw)
		}
	}
}

func TestKeyIDIsStableAndKeySpecific(t *testing.T) {
	pemText := testKeyPEM(t)
	a, _ := NewSigner(Config{PrivateKeyPEM: pemText})
	b, _ := NewSigner(Config{PrivateKeyPEM: pemText})
	if a.JWKS().Keys[0].Kid != b.JWKS().Keys[0].Kid {
		t.Error("the same key produced two different kids")
	}

	other := testSigner(t)
	if a.JWKS().Keys[0].Kid == other.JWKS().Keys[0].Kid {
		t.Error("two different keys produced the same kid")
	}
}

func TestNewSignerRejectsUnusableKeys(t *testing.T) {
	if _, err := NewSigner(Config{PrivateKeyPEM: "not pem"}); err == nil {
		t.Error("expected an error for non-PEM input")
	}

	rsaPEM := string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: []byte("nonsense")}))
	if _, err := NewSigner(Config{PrivateKeyPEM: rsaPEM}); err == nil {
		t.Error("expected an error for a non-EC key")
	}

	key, _ := ecdsa.GenerateKey(elliptic.P384(), rand.Reader)
	der, _ := x509.MarshalPKCS8PrivateKey(key)
	p384 := string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
	if _, err := NewSigner(Config{PrivateKeyPEM: p384}); err == nil {
		t.Error("expected an error for a P-384 key")
	}
}

func TestSEC1KeysAreAccepted(t *testing.T) {
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	der, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	sec1 := string(pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: der}))

	if _, err := NewSigner(Config{PrivateKeyPEM: sec1}); err != nil {
		t.Fatalf("NewSigner with a SEC1 key: %v", err)
	}
}

func TestChainOfReadsTheSessionClaim(t *testing.T) {
	signer := testSigner(t)

	signed, err := signer.Sign(Claims{UserID: "u1", ChainID: "chain-1"})
	if err != nil {
		t.Fatalf("Sign: %v", err)
	}
	chain, err := signer.ChainOf(context.Background(), signed)
	if err != nil || chain != "chain-1" {
		t.Fatalf("ChainOf = %q, %v", chain, err)
	}

	bare, err := signer.Sign(Claims{UserID: "u1"})
	if err != nil {
		t.Fatalf("Sign: %v", err)
	}
	if chain, err := signer.ChainOf(context.Background(), bare); err != nil || chain != "" {
		t.Fatalf("ChainOf without sid = %q, %v", chain, err)
	}

	if _, err := signer.ChainOf(context.Background(), bare+"x"); err == nil {
		t.Fatal("ChainOf accepted a tampered token")
	}
}

const leadingZeroXKeyPEM = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgg392Ic0GBGrm0eaq
OohiCMF7EyEwx1XZeHz9b+6n962hRANCAAQA4ZYX4ADXKtiXvlhVZrHmF/YW1hZC
GpyCZx4bOo+KA667K2HL6dWB/ZcxRwuSC7bzggJKbJhkOa1DmeoQLJtt
-----END PRIVATE KEY-----
`

const oddYKeyPEM = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgqbWBNykTqqexlQzH
fwR7ZMpzH3DbtCJH2crAAMvbMDOhRANCAASFJrSyptfjlz4eDLgqqfoavZ0rpQOW
OvljtIgke8nzeYcF3RwbqyQQGE8pSviUFeQnLoMjA4+0RXc/j9bruqhL
-----END PRIVATE KEY-----
`

const evenYKeyPEM = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgWQJM4ZKd2tOjL8w1
b3Hp3cOiHnVYZuWsEKXRuh7nWgGhRANCAAQ4T9yqOlOSNL80bRp/ogD5ZYPH32Os
/MFwI2G74p0PbaIxU6nU2IOm6POhUeGNuFhBCyxCj3oDC/ndLLFWkZio
-----END PRIVATE KEY-----
`

var goldenKeys = []struct {
	name, pem, kid, x, y string
}{
	{"leading zero x", leadingZeroXKeyPEM, "pyB1sWDmApQ", "AOGWF-AA1yrYl75YVWax5hf2FtYWQhqcgmceGzqPigM", "rrsrYcvp1YH9lzFHC5ILtvOCAkpsmGQ5rUOZ6hAsm20"},
	{"odd y", oddYKeyPEM, "fuxiN2pibJY", "hSa0sqbX45c-Hgy4Kqn6Gr2dK6UDljr5Y7SIJHvJ83k", "hwXdHBurJBAYTylK-JQV5CcugyMDj7RFdz-P1uu6qEs"},
	{"even y", evenYKeyPEM, "Tq9JhBKd8Kg", "OE_cqjpTkjS_NG0af6IA-WWDx99jrPzBcCNhu-KdD20", "ojFTqdTYg6bo86FR4Y24WEELLEKPegML-d0ssVaRmKg"},
}

func TestJWKSGolden(t *testing.T) {
	for _, g := range goldenKeys {
		t.Run(g.name, func(t *testing.T) {
			s, err := NewSigner(Config{PrivateKeyPEM: g.pem})
			if err != nil {
				t.Fatalf("NewSigner: %v", err)
			}
			raw, err := json.Marshal(s.JWKS())
			if err != nil {
				t.Fatalf("marshal: %v", err)
			}
			want := `{"keys":[{"kty":"EC","crv":"P-256","kid":"` + g.kid + `","alg":"ES256","use":"sig","x":"` + g.x + `","y":"` + g.y + `"}]}`
			if string(raw) != want {
				t.Errorf("JWKS =\n%s\nwant\n%s", raw, want)
			}
		})
	}
}

func TestFixedKeyTokenRoundTrips(t *testing.T) {
	for _, g := range goldenKeys {
		t.Run(g.name, func(t *testing.T) {
			signer, err := NewSigner(Config{PrivateKeyPEM: g.pem, Issuer: "family-manager", Audience: "family-manager"})
			if err != nil {
				t.Fatalf("NewSigner: %v", err)
			}
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				_ = json.NewEncoder(w).Encode(signer.JWKS())
			}))
			defer srv.Close()
			verifier, err := fmauth.NewVerifier(fmauth.VerifierConfig{JWKSURL: srv.URL, Issuer: "family-manager", Audience: "family-manager"})
			if err != nil {
				t.Fatalf("NewVerifier: %v", err)
			}
			signed, err := signer.Sign(Claims{UserID: "u1", FamilyID: "f1", MembershipGeneration: 3})
			if err != nil {
				t.Fatalf("Sign: %v", err)
			}
			header, _, err := jwt.NewParser().ParseUnverified(signed, jwt.MapClaims{})
			if err != nil {
				t.Fatalf("parse header: %v", err)
			}
			if kid, _ := header.Header["kid"].(string); kid != g.kid {
				t.Errorf("token kid = %q, want %q", kid, g.kid)
			}
			claims, err := verifier.Verify(context.Background(), signed)
			if err != nil {
				t.Fatalf("Verify: %v", err)
			}
			if claims.UserID != "u1" || claims.FamilyID != "f1" || claims.MembershipGeneration != 3 {
				t.Errorf("claims = %+v", claims)
			}
			if _, err := signer.Verify(context.Background(), signed); err != nil {
				t.Fatalf("Signer.Verify: %v", err)
			}
		})
	}
}
