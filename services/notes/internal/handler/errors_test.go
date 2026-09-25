package handler

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
	commonv1 "github.com/nnc/family-manager/sdk/go/common/v1"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/sdk/go/notes/v1/notesv1connect"
)

func TestTooLongParams(t *testing.T) {
	reason, params, ok := rpc.ReasonOf(TooLong("title", 500, "a title holds 1 to 500 characters"))
	if !ok || reason != ReasonTextTooLong || len(params) != 2 || params["field"] != "title" || params["max"] != "500" {
		t.Fatalf("TooLong = %q %v", reason, params)
	}
}

func TestEveryReasonRefusesWithItsCode(t *testing.T) {
	for reason, code := range Reasons() {
		err := Refuse(reason, "message for "+reason)
		got, params, ok := rpc.ReasonOf(err)
		if !ok || got != reason || len(params) != 0 {
			t.Errorf("Refuse(%q) carries %q %v", reason, got, params)
		}
		if err.Code() != code || err.Message() != "message for "+reason {
			t.Errorf("Refuse(%q) = %v %q, want %v", reason, err.Code(), err.Message(), code)
		}
	}
}

func TestRefuseRejectsAnUnknownReason(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Fatal("Refuse accepted a reason outside the table")
		}
	}()
	_ = Refuse("not_a_notes_reason", "x")
}

func TestNamedRefusals(t *testing.T) {
	cases := []struct {
		err     *connect.Error
		code    connect.Code
		reason  string
		message string
	}{
		{NoteNotFound(), connect.CodeNotFound, ReasonNoteNotFound, "that note does not exist"},
		{NotebookNotFound(), connect.CodeNotFound, ReasonNotebookNotFound, "that notebook does not exist"},
		{NoteVersionNotFound(), connect.CodeNotFound, ReasonNoteVersionNotFound, "that version does not exist"},
		{ShareNotFound(), connect.CodeNotFound, ReasonShareNotFound, "share not found"},
		{CommentNotFound(), connect.CodeNotFound, ReasonCommentNotFound, "comment not found"},
		{StorageUnavailable(), connect.CodeUnavailable, ReasonImageStorageUnavailable, "file storage is unavailable"},
		{StorageNotConfigured(), connect.CodeUnavailable, ReasonImageStorageUnavailable, "file storage is not configured on this server"},
	}
	for _, c := range cases {
		reason, _, _ := rpc.ReasonOf(c.err)
		if c.err.Code() != c.code || reason != c.reason || c.err.Message() != c.message {
			t.Errorf("%v %q %q, want %v %q %q", c.err.Code(), reason, c.err.Message(), c.code, c.reason, c.message)
		}
	}
}

func TestPlainErrorsCarryNoReason(t *testing.T) {
	for _, err := range []*connect.Error{
		InvalidArgument("page_token is not valid"),
		NotFound("that attachment does not exist"),
		FailedPrecondition("nothing has been uploaded yet"),
		PermissionDenied("x"),
		Unavailable("y"),
	} {
		if _, _, ok := rpc.ReasonOf(err); ok {
			t.Errorf("%v carries a reason", err)
		}
	}
}

func TestFailKeepsConnectErrorsAndHidesTheRest(t *testing.T) {
	h := New(Options{Log: slog.New(slog.DiscardHandler)})
	ctx := context.Background()
	if err := h.Fail(ctx, nil, "x"); err != nil {
		t.Fatalf("Fail(nil) = %v", err)
	}
	refusal := NoteNotFound()
	if err := h.Fail(ctx, refusal, "x"); !errors.Is(err, refusal) {
		t.Fatalf("Fail changed a connect error: %v", err)
	}
	storage := h.Fail(ctx, errors.Join(ErrStorageUnavailable, errors.New("dial tcp")), "upload")
	if reason, _, _ := rpc.ReasonOf(storage); connect.CodeOf(storage) != connect.CodeUnavailable || reason != ReasonImageStorageUnavailable {
		t.Fatalf("storage failure = %v %q", storage, reason)
	}
	internal := h.Fail(ctx, errors.New(`pq: relation "notes" does not exist`), "load")
	if connect.CodeOf(internal) != connect.CodeInternal || strings.Contains(internal.Error(), "relation") {
		t.Fatalf("internal failure = %v", internal)
	}
}

type endedStub struct {
	ended bool
	err   error
	got   []any
}

func (s *endedStub) Ended(_ context.Context, family, user pgtype.UUID, generation int64) (bool, error) {
	s.got = []any{family, user, generation}
	return s.ended, s.err
}

func withClaims(c *fmauth.Claims) context.Context {
	return fmauth.WithClaims(context.Background(), c)
}

const (
	family = "6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60"
	user   = "0c9a1b2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d"
)

func TestCallerRefusesLikeTheJavaCallerContext(t *testing.T) {
	cases := []struct {
		name    string
		ctx     context.Context
		stub    *endedStub
		code    connect.Code
		reason  string
		message string
	}{
		{"no claims", context.Background(), nil, connect.CodeUnauthenticated, "", ""},
		{"no family", withClaims(&fmauth.Claims{UserID: user}), nil, connect.CodeFailedPrecondition, ReasonNoFamily, "The caller belongs to no family yet."},
		{"family not a uuid", withClaims(&fmauth.Claims{UserID: user, FamilyID: "f1"}), nil, connect.CodeFailedPrecondition, "", "The family_id claim is not a UUID."},
		{"ended", withClaims(&fmauth.Claims{UserID: user, FamilyID: family, MembershipGeneration: 3}), &endedStub{ended: true}, connect.CodeFailedPrecondition, ReasonMembershipStale, "This family membership has ended; sign in again."},
		{"lookup fails", withClaims(&fmauth.Claims{UserID: user, FamilyID: family}), &endedStub{err: errors.New("db down")}, connect.CodeInternal, rpc.ReasonInternal, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			opts := Options{Log: slog.New(slog.DiscardHandler)}
			if c.stub != nil {
				opts.Membership = c.stub
			}
			_, err := New(opts).Caller(c.ctx)
			reason, _, _ := rpc.ReasonOf(err)
			if connect.CodeOf(err) != c.code || reason != c.reason {
				t.Fatalf("Caller = %v (%q), want %v %q", err, reason, c.code, c.reason)
			}
			var cerr *connect.Error
			if c.message != "" && (!errors.As(err, &cerr) || cerr.Message() != c.message) {
				t.Fatalf("message = %v, want %q", err, c.message)
			}
		})
	}
}

func TestCallerPassesTheGenerationAndSkipsNonUUIDSubjects(t *testing.T) {
	stub := &endedStub{}
	h := New(Options{Membership: stub})
	caller, err := h.Caller(withClaims(&fmauth.Claims{UserID: user, FamilyID: family, MembershipGeneration: 7, Email: "a@b", Locale: "en"}))
	if err != nil {
		t.Fatal(err)
	}
	if caller.UserID != user || caller.Family() != family || caller.Email != "a@b" || caller.Locale != "en" || !caller.User.Valid {
		t.Fatalf("caller = %+v", caller)
	}
	if len(stub.got) != 3 || stub.got[2] != int64(7) {
		t.Fatalf("Ended called with %v", stub.got)
	}

	stub = &endedStub{ended: true}
	caller, err = New(Options{Membership: stub}).Caller(withClaims(&fmauth.Claims{UserID: "telegram:42", FamilyID: family}))
	if err != nil || caller.User.Valid || stub.got != nil {
		t.Fatalf("non-uuid subject: %+v %v, Ended called with %v", caller, err, stub.got)
	}
}

func TestCallerReadsUUIDsLikeJavaUUIDFromString(t *testing.T) {
	cases := []struct {
		name, subject, family string
		user, familyOut       string
		refused               bool
	}{
		{"short groups", "1-2-3-4-5", family, "00000001-0002-0003-0004-000000000005", family, false},
		{"upper case", strings.ToUpper(user), family, user, family, false},
		{"lenient family", user, "6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f6", user, "6f1d0a52-6b8e-4c43-9a2e-02f1c3d4e5f6", false},
		{"braces subject", "{" + user + "}", family, "", family, false},
		{"urn subject", "urn:uuid:" + user, family, "", family, false},
		{"no dashes subject", strings.ReplaceAll(user, "-", ""), family, "", family, false},
		{"braces family", user, "{" + family + "}", "", "", true},
		{"no dashes family", user, strings.ReplaceAll(family, "-", ""), "", "", true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			stub := &endedStub{}
			caller, err := New(Options{Membership: stub}).Caller(withClaims(&fmauth.Claims{UserID: c.subject, FamilyID: c.family}))
			if c.refused {
				if connect.CodeOf(err) != connect.CodeFailedPrecondition {
					t.Fatalf("Caller = %+v %v, want the family_id refusal", caller, err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if caller.UserID != c.subject || caller.Family() != c.familyOut {
				t.Fatalf("caller = %+v", caller)
			}
			got := ""
			if caller.User.Valid {
				got = pgconv.UUIDString(caller.User)
			}
			if got != c.user {
				t.Fatalf("user = %q, want %q", got, c.user)
			}
			if (c.user != "") != (stub.got != nil) {
				t.Fatalf("Ended called with %v for user %q", stub.got, c.user)
			}
		})
	}
}

func TestCallerReadsABlankSubjectLikeJavaIsBlank(t *testing.T) {
	for _, subject := range []string{"", " ", "\u2003\t", "\u001c"} {
		_, err := New(Options{}).Caller(withClaims(&fmauth.Claims{UserID: subject, FamilyID: family}))
		if connect.CodeOf(err) != connect.CodeFailedPrecondition {
			t.Fatalf("subject %q: %v, want the no-subject refusal", subject, err)
		}
	}
	caller, err := New(Options{}).Caller(withClaims(&fmauth.Claims{UserID: "\u00a0", FamilyID: family}))
	if err != nil || caller.User.Valid {
		t.Fatalf("a no-break space is not blank to Java: %+v %v", caller, err)
	}
}

type tokens map[string]*fmauth.Claims

func (t tokens) Verify(_ context.Context, token string) (*fmauth.Claims, error) {
	if c, ok := t[token]; ok {
		return c, nil
	}
	return nil, fmauth.ErrInvalidToken
}

type refusing struct {
	*Handler
	err error
}

func (r refusing) GetNote(ctx context.Context, _ *connect.Request[notesv1.GetNoteRequest]) (*connect.Response[notesv1.GetNoteResponse], error) {
	if _, err := r.Caller(ctx); err != nil {
		return nil, err
	}
	return nil, r.err
}

type wireError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	Details []struct {
		Type  string `json:"type"`
		Value string `json:"value"`
	} `json:"details"`
}

func callAt(t *testing.T, srv *httptest.Server, prefix, token, body string) (int, wireError) {
	t.Helper()
	req, err := http.NewRequest(http.MethodPost, srv.URL+prefix+notesv1connect.NotesServiceGetNoteProcedure, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := srv.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	var out wireError
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatalf("error body %q: %v", raw, err)
	}
	return resp.StatusCode, out
}

func TestRefusalsOnTheWireLookLikeJava(t *testing.T) {
	log := slog.New(slog.DiscardHandler)
	h := New(Options{Log: log})
	verifier := tokens{
		"member":   {UserID: user, FamilyID: family},
		"orphan":   {UserID: user},
		"tooLong":  {UserID: user, FamilyID: family},
		"internal": {UserID: user, FamilyID: family},
	}
	errs := map[string]error{
		"member":   NoteNotFound(),
		"tooLong":  TooLong("body", 4000, "a comment holds at most 4000 characters"),
		"internal": h.Fail(context.Background(), errors.New("boom"), "x"),
	}
	mux := http.NewServeMux()
	for name := range verifier {
		path, svc := notesv1connect.NewNotesServiceHandler(refusing{h, errs[name]}, HandlerOptions(log, tokens{name: verifier[name]})...)
		mux.Handle("/"+name+path, http.StripPrefix("/"+name, svc))
	}
	srv := httptest.NewServer(mux)
	defer srv.Close()

	cases := []struct {
		token   string
		status  int
		code    string
		message string
		reason  string
		params  map[string]string
	}{
		{"member", http.StatusNotFound, "not_found", "that note does not exist", ReasonNoteNotFound, nil},
		{"orphan", http.StatusBadRequest, "failed_precondition", "The caller belongs to no family yet.", ReasonNoFamily, nil},
		{"tooLong", http.StatusBadRequest, "invalid_argument", "a comment holds at most 4000 characters", ReasonTextTooLong, map[string]string{"field": "body", "max": "4000"}},
		{"internal", http.StatusInternalServerError, "internal", "", rpc.ReasonInternal, nil},
	}
	for _, c := range cases {
		t.Run(c.token, func(t *testing.T) {
			status, body := callAt(t, srv, "/"+c.token, c.token, `{"noteId":"1"}`)
			if status != c.status || body.Code != c.code {
				t.Fatalf("status %d code %q, want %d %q", status, body.Code, c.status, c.code)
			}
			if c.message != "" && body.Message != c.message {
				t.Fatalf("message %q, want %q", body.Message, c.message)
			}
			if len(body.Details) != 1 || body.Details[0].Type != "common.v1.ErrorReason" {
				t.Fatalf("details = %+v", body.Details)
			}
			raw, err := base64.RawStdEncoding.DecodeString(body.Details[0].Value)
			if err != nil {
				t.Fatalf("detail value is not unpadded base64: %v", err)
			}
			var detail commonv1.ErrorReason
			if err := proto.Unmarshal(raw, &detail); err != nil {
				t.Fatal(err)
			}
			if detail.GetReason() != c.reason {
				t.Fatalf("reason %q, want %q", detail.GetReason(), c.reason)
			}
			if c.params != nil && (len(detail.GetParams()) != len(c.params) || detail.GetParams()["field"] != c.params["field"] || detail.GetParams()["max"] != c.params["max"]) {
				t.Fatalf("params %v, want %v", detail.GetParams(), c.params)
			}
		})
	}

	status, body := callAt(t, srv, "/member", "", `{"noteId":"1"}`)
	if status != http.StatusUnauthorized || body.Code != "unauthenticated" || len(body.Details) != 0 {
		t.Fatalf("no token = %d %+v", status, body)
	}
	status, body = callAt(t, srv, "/member", "member", "{\"noteId\":\"a\\u0000b\"}")
	if status != http.StatusBadRequest || body.Code != "invalid_argument" || body.Message != "text must not contain the NUL character" || len(body.Details) != 0 {
		t.Fatalf("NUL = %d %+v", status, body)
	}
	status, body = callAt(t, srv, "/orphan", "member", `{"noteId":"1"}`)
	if status != http.StatusUnauthorized || body.Code != "unauthenticated" {
		t.Fatalf("a token the verifier refuses = %d %+v", status, body)
	}
}

func TestPinCallerRefusalsExactly(t *testing.T) {
	type want struct {
		code    connect.Code
		reason  string
		message string
	}
	noSubject := want{connect.CodeFailedPrecondition, "", "The access token carries no subject."}
	noFamily := want{connect.CodeFailedPrecondition, ReasonNoFamily, "The caller belongs to no family yet."}
	badFamily := want{connect.CodeFailedPrecondition, "", "The family_id claim is not a UUID."}
	stale := want{connect.CodeFailedPrecondition, ReasonMembershipStale, "This family membership has ended; sign in again."}
	cases := []struct {
		name   string
		claims *fmauth.Claims
		stub   *endedStub
		want   want
		called bool
	}{
		{"no subject", &fmauth.Claims{FamilyID: family}, &endedStub{}, noSubject, false},
		{"no subject before no family", &fmauth.Claims{UserID: " "}, &endedStub{}, noSubject, false},
		{"no subject before a bad family", &fmauth.Claims{UserID: "", FamilyID: "f1"}, &endedStub{}, noSubject, false},
		{"no family before a bad subject", &fmauth.Claims{UserID: "telegram:42", FamilyID: "\t"}, &endedStub{}, noFamily, false},
		{"bad family before a bad subject", &fmauth.Claims{UserID: "telegram:42", FamilyID: "f1"}, &endedStub{}, badFamily, false},
		{"bad family before the membership check", &fmauth.Claims{UserID: user, FamilyID: "f1"}, &endedStub{ended: true}, badFamily, false},
		{"stale", &fmauth.Claims{UserID: user, FamilyID: family, MembershipGeneration: 4}, &endedStub{ended: true}, stale, true},
		{"empty generation stale", &fmauth.Claims{UserID: user, FamilyID: family}, &endedStub{ended: true}, stale, true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := New(Options{Log: slog.New(slog.DiscardHandler), Membership: c.stub}).Caller(withClaims(c.claims))
			var cerr *connect.Error
			if !errors.As(err, &cerr) {
				t.Fatalf("Caller = %v, want a connect error", err)
			}
			reason, _, _ := rpc.ReasonOf(err)
			if cerr.Code() != c.want.code || reason != c.want.reason || cerr.Message() != c.want.message {
				t.Fatalf("Caller = %v %q %q, want %v %q %q", cerr.Code(), reason, cerr.Message(), c.want.code, c.want.reason, c.want.message)
			}
			if c.want.reason == "" && len(cerr.Details()) != 0 {
				t.Fatalf("a plain refusal carries %d details", len(cerr.Details()))
			}
			if (c.stub.got != nil) != c.called {
				t.Fatalf("Ended called with %v, want called=%v", c.stub.got, c.called)
			}
		})
	}
}

func TestPinCallerWithoutClaimsAnswersLikeRequire(t *testing.T) {
	_, err := New(Options{Membership: &endedStub{}}).Caller(context.Background())
	_, want := fmauth.Require(context.Background())
	if err == nil || want == nil || err.Error() != want.Error() || connect.CodeOf(err) != connect.CodeOf(want) {
		t.Fatalf("Caller = %v, want %v", err, want)
	}
}

func TestPinCallerWithoutAMembershipCheckSkipsIt(t *testing.T) {
	caller, err := New(Options{}).Caller(withClaims(&fmauth.Claims{UserID: user, FamilyID: family, MembershipGeneration: 9}))
	if err != nil || !caller.User.Valid || caller.Family() != family {
		t.Fatalf("Caller = %+v %v", caller, err)
	}
}

func TestPinCallerLookupFailureIsInternal(t *testing.T) {
	_, err := New(Options{Log: slog.New(slog.DiscardHandler), Membership: &endedStub{err: errors.New("db down")}}).
		Caller(withClaims(&fmauth.Claims{UserID: user, FamilyID: family}))
	var cerr *connect.Error
	if !errors.As(err, &cerr) || cerr.Code() != connect.CodeInternal || strings.Contains(cerr.Message(), "db down") {
		t.Fatalf("Caller = %v", err)
	}
	_, err = New(Options{Log: slog.New(slog.DiscardHandler), Membership: &endedStub{err: ErrStorageUnavailable}}).
		Caller(withClaims(&fmauth.Claims{UserID: user, FamilyID: family}))
	if reason, _, _ := rpc.ReasonOf(err); reason != ReasonImageStorageUnavailable {
		t.Fatalf("a storage error from the check = %v", err)
	}
}

func TestPinSharedReasonsKeepTheirStrings(t *testing.T) {
	for got, want := range map[string]string{
		ReasonNoFamily:          "no_family",
		ReasonMembershipStale:   "membership_stale",
		ReasonMemberNotInFamily: "member_not_in_family",
		ReasonNameRequired:      "name_required",
		ReasonTextTooLong:       "text_too_long",
	} {
		if got != want {
			t.Errorf("reason %q, want %q", got, want)
		}
	}
	for _, r := range []string{rpc.ReasonNoFamily, rpc.ReasonMembershipStale, rpc.ReasonMemberNotInFamily, rpc.ReasonNameRequired, rpc.ReasonTextTooLong} {
		if _, ok := ReasonCode(r); !ok {
			t.Errorf("shared reason %q is not in the notes table", r)
		}
	}
}
