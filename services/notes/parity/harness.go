//go:build parity

package parity

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"

	authv1 "github.com/nnc/family-manager/sdk/go/auth/v1"
	commonv1 "github.com/nnc/family-manager/sdk/go/common/v1"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
)

const (
	NotesService  = "notes.v1.NotesService"
	AuthService   = "auth.v1.AuthService"
	FamilyService = "family.v1.FamilyService"
	ReasonType    = "common.v1.ErrorReason"
)

type Codec int

const (
	JSON Codec = iota
	Binary
)

func (c Codec) String() string {
	if c == Binary {
		return "binary"
	}
	return "json"
}

var Codecs = []Codec{JSON, Binary}

type Env struct {
	NotesURL  string
	AuthURL   string
	FamilyURL string
	NATSURL   string
}

var (
	envOnce sync.Once
	envVal  Env
)

func Environment(t testing.TB) Env {
	t.Helper()
	envOnce.Do(func() {
		envVal = Env{
			NotesURL:  strings.TrimRight(strings.TrimSpace(os.Getenv("NOTES_PARITY_URL")), "/"),
			AuthURL:   strings.TrimRight(setting("NOTES_PARITY_AUTH_URL", "http://localhost:8081"), "/"),
			FamilyURL: strings.TrimRight(setting("NOTES_PARITY_FAMILY_URL", "http://localhost:8082"), "/"),
			NATSURL:   setting("NOTES_PARITY_NATS_URL", "nats://localhost:4222"),
		}
	})
	if envVal.NotesURL == "" {
		t.Fatal("NOTES_PARITY_URL is not set: run `just notes-parity <url>`")
	}
	return envVal
}

func setting(name, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(name)); value != "" {
		return value
	}
	return fallback
}

type RPCError struct {
	Status      int
	ContentType string
	Code        string
	Message     string
	Reason      string
	Params      map[string]string
	Details     int
	Raw         []byte
}

func (e *RPCError) Error() string {
	return fmt.Sprintf("%d %s %q reason=%q params=%v", e.Status, e.Code, e.Message, e.Reason, e.Params)
}

type Client struct {
	Base  string
	Token func() string
	Codec Codec
	HTTP  *http.Client
}

var httpClient = &http.Client{Timeout: 60 * time.Second}

func (c *Client) Invoke(service, method string, req, resp proto.Message) ([]byte, *RPCError, error) {
	var body []byte
	var err error
	contentType := "application/json"
	if c.Codec == Binary {
		contentType = "application/proto"
		body, err = proto.Marshal(req)
	} else {
		body, err = protojson.Marshal(req)
	}
	if err != nil {
		return nil, nil, err
	}
	status, header, raw, err := c.Post(service+"/"+method, contentType, body)
	if err != nil {
		return nil, nil, err
	}
	if status != http.StatusOK {
		return nil, ParseError(status, header.Get("Content-Type"), raw), nil
	}
	got := header.Get("Content-Type")
	if c.Codec == Binary {
		if got != "application/proto" {
			return nil, nil, fmt.Errorf("%s/%s answered Content-Type %q, want application/proto", service, method, got)
		}
		if err := proto.Unmarshal(raw, resp); err != nil {
			return nil, nil, fmt.Errorf("%s/%s: binary body: %w", service, method, err)
		}
		printed, err := protojson.MarshalOptions{EmitDefaultValues: true}.Marshal(resp)
		if err != nil {
			return nil, nil, err
		}
		return printed, nil, nil
	}
	if !strings.HasPrefix(got, "application/json") {
		return nil, nil, fmt.Errorf("%s/%s answered Content-Type %q, want application/json", service, method, got)
	}
	if err := protojson.Unmarshal(raw, resp); err != nil {
		return nil, nil, fmt.Errorf("%s/%s: JSON body %s: %w", service, method, raw, err)
	}
	return raw, nil, nil
}

func (c *Client) Post(path, contentType string, body []byte) (int, http.Header, []byte, error) {
	req, err := http.NewRequestWithContext(context.Background(), http.MethodPost, c.Base+"/"+path, bytes.NewReader(body))
	if err != nil {
		return 0, nil, nil, err
	}
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("Connect-Protocol-Version", "1")
	if c.Token != nil {
		if token := c.Token(); token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
	}
	hc := c.HTTP
	if hc == nil {
		hc = httpClient
	}
	res, err := hc.Do(req)
	if err != nil {
		return 0, nil, nil, err
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		return 0, nil, nil, err
	}
	return res.StatusCode, res.Header, raw, nil
}

func ParseError(status int, contentType string, raw []byte) *RPCError {
	out := &RPCError{Status: status, ContentType: contentType, Raw: raw}
	var wire struct {
		Code    string `json:"code"`
		Message string `json:"message"`
		Details []struct {
			Type  string `json:"type"`
			Value string `json:"value"`
		} `json:"details"`
	}
	if err := json.Unmarshal(raw, &wire); err != nil {
		return out
	}
	out.Code = wire.Code
	out.Message = wire.Message
	out.Details = len(wire.Details)
	for _, detail := range wire.Details {
		if detail.Type != ReasonType {
			continue
		}
		value, err := base64.RawStdEncoding.DecodeString(strings.TrimRight(detail.Value, "="))
		if err != nil {
			continue
		}
		var reason commonv1.ErrorReason
		if proto.Unmarshal(value, &reason) == nil {
			out.Reason = reason.GetReason()
			out.Params = reason.GetParams()
		}
	}
	return out
}

type User struct {
	t        testing.TB
	env      Env
	codec    Codec
	mu       sync.Mutex
	ID       string
	Email    string
	Password string
	access   string
	refresh  string
}

func (u *User) Access() string {
	u.mu.Lock()
	defer u.mu.Unlock()
	return u.access
}

func (u *User) SetAccess(token string) {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.access = token
}

func (u *User) Codec() Codec {
	return u.codec
}

func (u *User) notes(codec Codec) *Client {
	return &Client{Base: u.env.NotesURL, Token: u.Access, Codec: codec}
}

func (u *User) Notes() *Client {
	return u.notes(u.codec)
}

func (u *User) NotesIn(codec Codec) *Client {
	return u.notes(codec)
}

func (u *User) Do(method string, req, resp proto.Message) ([]byte, *RPCError) {
	u.t.Helper()
	raw, rerr, err := u.Notes().Invoke(NotesService, method, req, resp)
	if err != nil {
		u.t.Fatalf("%s: %v", method, err)
	}
	return raw, rerr
}

func (u *User) Call(method string, req, resp proto.Message) []byte {
	u.t.Helper()
	raw, rerr := u.Do(method, req, resp)
	if rerr != nil {
		u.t.Fatalf("%s (%s): unexpected error %v", method, u.codec, rerr)
	}
	return raw
}

func (u *User) Refuse(method string, req, resp proto.Message) *RPCError {
	u.t.Helper()
	raw, rerr := u.Do(method, req, resp)
	if rerr == nil {
		u.t.Fatalf("%s (%s): want an error, got %s", method, u.codec, raw)
	}
	return rerr
}

func (u *User) service(base, service, method string, req, resp proto.Message) *RPCError {
	u.t.Helper()
	c := &Client{Base: base, Token: u.Access, Codec: JSON}
	_, rerr, err := c.Invoke(service, method, req, resp)
	if err != nil {
		u.t.Fatalf("%s/%s: %v", service, method, err)
	}
	return rerr
}

func (u *User) Auth(method string, req, resp proto.Message) {
	u.t.Helper()
	if rerr := u.service(u.env.AuthURL, AuthService, method, req, resp); rerr != nil {
		u.t.Fatalf("auth %s: %v", method, rerr)
	}
}

func (u *User) Family(method string, req, resp proto.Message) {
	u.t.Helper()
	if rerr := u.service(u.env.FamilyURL, FamilyService, method, req, resp); rerr != nil {
		u.t.Fatalf("family %s: %v", method, rerr)
	}
}

func (u *User) FamilyRefuse(method string, req, resp proto.Message) *RPCError {
	u.t.Helper()
	return u.service(u.env.FamilyURL, FamilyService, method, req, resp)
}

func (u *User) Refresh() {
	u.t.Helper()
	var resp authv1.RefreshResponse
	u.mu.Lock()
	refresh := u.refresh
	u.mu.Unlock()
	c := &Client{Base: u.env.AuthURL, Codec: JSON}
	_, rerr, err := c.Invoke(AuthService, "Refresh", &authv1.RefreshRequest{RefreshToken: refresh}, &resp)
	if err != nil || rerr != nil {
		u.t.Fatalf("auth Refresh: %v %v", err, rerr)
	}
	u.mu.Lock()
	u.access = resp.GetAccessToken()
	u.refresh = resp.GetRefreshToken()
	u.mu.Unlock()
}

func (u *User) Claims() map[string]any {
	u.t.Helper()
	parts := strings.Split(u.Access(), ".")
	if len(parts) != 3 {
		u.t.Fatalf("access token is not a JWT")
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		u.t.Fatalf("token payload: %v", err)
	}
	claims := map[string]any{}
	if err := json.Unmarshal(payload, &claims); err != nil {
		u.t.Fatalf("token claims: %v", err)
	}
	return claims
}

func randomHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

func NewUser(t testing.TB, codec Codec) *User {
	t.Helper()
	env := Environment(t)
	u := &User{
		t:        t,
		env:      env,
		codec:    codec,
		Email:    "parity-" + randomHex(6) + "@example.test",
		Password: "Parity-" + randomHex(8),
	}
	var reg authv1.RegisterResponse
	u.Auth("Register", &authv1.RegisterRequest{Email: u.Email, Password: u.Password, Name: "Parity Tester"}, &reg)
	u.ID = reg.GetUserId()
	var login authv1.LoginResponse
	u.Auth("Login", &authv1.LoginRequest{Email: u.Email, Password: u.Password}, &login)
	u.access = login.GetAccessToken()
	u.refresh = login.GetRefreshToken()
	if u.ID == "" || u.access == "" {
		t.Fatalf("auth did not return a user id and token")
	}
	return u
}

type Household struct {
	t       testing.TB
	ID      string
	Owner   *User
	Members []*User
}

func NewHousehold(t testing.TB, codec Codec, members int) *Household {
	t.Helper()
	owner := NewUser(t, codec)
	var created familyv1.CreateFamilyResponse
	owner.Family("CreateFamily", &familyv1.CreateFamilyRequest{Name: "Parity " + randomHex(3)}, &created)
	owner.Refresh()
	h := &Household{t: t, ID: created.GetFamily().GetId(), Owner: owner}
	for i := 0; i < members; i++ {
		member := NewUser(t, codec)
		h.Join(member)
		h.Members = append(h.Members, member)
	}
	return h
}

func (h *Household) Join(u *User) {
	h.t.Helper()
	var invited familyv1.InviteMemberResponse
	h.Owner.Family("InviteMember", &familyv1.InviteMemberRequest{
		FamilyId: h.ID, Email: u.Email, Role: familyv1.Role_ROLE_MEMBER,
	}, &invited)
	var accepted familyv1.AcceptInvitationResponse
	u.Family("AcceptInvitation", &familyv1.AcceptInvitationRequest{Token: invited.GetToken()}, &accepted)
	u.Refresh()
}

func (h *Household) Remove(u *User) {
	h.t.Helper()
	h.Owner.Family("RemoveMember", &familyv1.RemoveMemberRequest{FamilyId: h.ID, UserId: u.ID}, &familyv1.RemoveMemberResponse{})
}

func (h *Household) Everyone() []*User {
	return append([]*User{h.Owner}, h.Members...)
}

func (u *User) SetLocale(locale string) {
	u.t.Helper()
	u.Family("UpdateMySettings", &familyv1.UpdateMySettingsRequest{Locale: locale}, &familyv1.UpdateMySettingsResponse{})
	u.Refresh()
}

func EachCodec(t *testing.T, run func(t *testing.T, codec Codec)) {
	t.Helper()
	for _, codec := range Codecs {
		t.Run(codec.String(), func(t *testing.T) {
			run(t, codec)
		})
	}
}

func Eventually(t testing.TB, within time.Duration, what string, check func() bool) {
	t.Helper()
	deadline := time.Now().Add(within)
	for {
		if check() {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("timed out after %s waiting for %s", within, what)
		}
		time.Sleep(200 * time.Millisecond)
	}
}

var connectStatus = map[string]int{
	"canceled":            499,
	"unknown":             500,
	"invalid_argument":    400,
	"deadline_exceeded":   504,
	"not_found":           404,
	"already_exists":      409,
	"permission_denied":   403,
	"resource_exhausted":  429,
	"failed_precondition": 412,
	"aborted":             409,
	"out_of_range":        400,
	"unimplemented":       501,
	"internal":            500,
	"unavailable":         503,
	"data_loss":           500,
	"unauthenticated":     401,
}

type Want struct {
	Code    string
	Reason  string
	Params  map[string]string
	Message string
}

func Expect(t testing.TB, got *RPCError, want Want) {
	t.Helper()
	if got == nil {
		t.Fatalf("want %s/%s, got success", want.Code, want.Reason)
	}
	if got.Code != want.Code {
		t.Fatalf("code = %q, want %q (%v; body %s)", got.Code, want.Code, got, got.Raw)
	}
	status, ok := connectStatus[want.Code]
	if !ok {
		t.Fatalf("unknown code %q", want.Code)
	}
	switch {
	case want.Code == "failed_precondition":
		if got.Status != 412 && got.Status != 400 {
			t.Fatalf("failed_precondition answered HTTP %d, want 412 (Java) or 400 (connect-go, ADR 0026)", got.Status)
		}
	case got.Status != status:
		t.Fatalf("%s answered HTTP %d, want %d", want.Code, got.Status, status)
	}
	if !strings.HasPrefix(got.ContentType, "application/json") {
		t.Fatalf("error Content-Type = %q, want application/json", got.ContentType)
	}
	if want.Code == "internal" {
		if got.Reason != "" && got.Reason != "internal" {
			t.Fatalf("internal error reason = %q, want none (Java) or internal (ADR 0026)", got.Reason)
		}
		return
	}
	if got.Reason != want.Reason {
		t.Fatalf("reason = %q, want %q (%v)", got.Reason, want.Reason, got)
	}
	if want.Reason == "" && got.Details != 0 {
		t.Fatalf("error carries %d details, want none: %s", got.Details, got.Raw)
	}
	if want.Reason != "" && got.Details != 1 {
		t.Fatalf("error carries %d details, want exactly the reason: %s", got.Details, got.Raw)
	}
	if len(got.Params) != len(want.Params) {
		t.Fatalf("params = %v, want %v", got.Params, want.Params)
	}
	for key, value := range want.Params {
		if got.Params[key] != value {
			t.Fatalf("params = %v, want %v", got.Params, want.Params)
		}
	}
	if want.Message != "" && got.Message != want.Message {
		t.Fatalf("message = %q, want %q", got.Message, want.Message)
	}
}

func ExpectUnauthenticated(t testing.TB, status int, contentType string, raw []byte) {
	t.Helper()
	if status != http.StatusUnauthorized {
		t.Fatalf("no or bad token answered HTTP %d, want 401: %s", status, raw)
	}
	if strings.HasPrefix(contentType, "application/problem+json") {
		return
	}
	if !strings.HasPrefix(contentType, "application/json") {
		t.Fatalf("401 Content-Type = %q, want application/problem+json (Java) or a Connect JSON error (ADR 0026)", contentType)
	}
	parsed := ParseError(status, contentType, raw)
	if parsed.Code != "unauthenticated" {
		t.Fatalf("401 code = %q, want unauthenticated: %s", parsed.Code, raw)
	}
}
