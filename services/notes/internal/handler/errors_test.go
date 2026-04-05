package handler

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"sort"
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

const javaMain = "../../src/main/java/com/example/notesjava"

var (
	javaReasonConst   = regexp.MustCompile(`public static final String ([A-Z_]+) = "([a-z_]+)";`)
	javaReasonUse     = regexp.MustCompile(`ErrorReasons\.([A-Z][A-Z_]+)\b`)
	javaFactory       = regexp.MustCompile(`ConnectException\.([a-z][A-Za-z]+)\(`)
	javaCatchToCode   = regexp.MustCompile(`catch \(([A-Za-z.]+) ex\) \{\s*(?:log\.[^;]*;\s*)?return error\(ConnectCode\.([A-Z_]+)`)
	javaRejectedCatch = regexp.MustCompile(`catch \(ImageUpload\.Rejected ex\) \{\s*throw ConnectException\.([a-z][A-Za-z]+)\(ex\.getMessage\(\)\)\.because\(ex\.reason\(\)\)`)
	javaParamReason   = regexp.MustCompile(`ConnectException\.([a-z][A-Za-z]+)\(refusal\)\.because\(reason\)`)
	javaConnectCode   = regexp.MustCompile(`ConnectCode\.([A-Z_]+)`)
)

var javaFactoryCodes = map[string]connect.Code{
	"invalidArgument":    connect.CodeInvalidArgument,
	"notFound":           connect.CodeNotFound,
	"permissionDenied":   connect.CodePermissionDenied,
	"resourceExhausted":  connect.CodeResourceExhausted,
	"unavailable":        connect.CodeUnavailable,
	"unimplemented":      connect.CodeUnimplemented,
	"failedPrecondition": connect.CodeFailedPrecondition,
}

func javaCode(t *testing.T, name string) connect.Code {
	t.Helper()
	var code connect.Code
	if err := code.UnmarshalText([]byte(strings.ToLower(name))); err != nil {
		t.Fatalf("Java ConnectCode.%s has no connect-go code: %v", name, err)
	}
	return code
}

func factoryCode(t *testing.T, name string) connect.Code {
	t.Helper()
	code, ok := javaFactoryCodes[name]
	if !ok {
		t.Fatalf("Java ConnectException.%s is not a known factory", name)
	}
	return code
}

type javaUse struct {
	constant string
	code     connect.Code
	where    string
}

func readJava(t *testing.T) map[string]string {
	t.Helper()
	if _, err := os.Stat(javaMain); errors.Is(err, fs.ErrNotExist) {
		t.Skip("the Java notes service is gone; the Go reason table stands on its own")
	}
	files := map[string]string{}
	err := filepath.WalkDir(javaMain, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".java") {
			return err
		}
		body, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		files[filepath.ToSlash(strings.TrimPrefix(path, javaMain+"/"))] = string(body)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return files
}

func javaReasons(t *testing.T, files map[string]string) map[string]string {
	t.Helper()
	src, ok := files["common/error/ErrorReasons.java"]
	if !ok {
		t.Fatal("common/error/ErrorReasons.java not found")
	}
	out := map[string]string{}
	for _, m := range javaReasonConst.FindAllStringSubmatch(src, -1) {
		out[m[1]] = m[2]
	}
	if len(out) == 0 {
		t.Fatal("no reason constants parsed from ErrorReasons.java")
	}
	return out
}

func javaExceptionCodes(t *testing.T, files map[string]string) map[string]connect.Code {
	t.Helper()
	src := files["common/connect/ConnectController.java"]
	out := map[string]connect.Code{}
	for _, m := range javaCatchToCode.FindAllStringSubmatch(src, -1) {
		out[m[1]] = javaCode(t, m[2])
	}
	for _, name := range []string{"MissingFamilyException", "ResourceNotFoundException", "StorageUnavailableException"} {
		if _, ok := out[name]; !ok {
			t.Fatalf("ConnectController maps no code for %s", name)
		}
	}
	return out
}

func javaUses(t *testing.T, files map[string]string) []javaUse {
	t.Helper()
	exceptions := javaExceptionCodes(t, files)
	var rejected, param connect.Code
	for _, src := range files {
		if m := javaRejectedCatch.FindStringSubmatch(src); m != nil {
			rejected = factoryCode(t, m[1])
		}
		if m := javaParamReason.FindStringSubmatch(src); m != nil {
			param = factoryCode(t, m[1])
		}
	}
	if rejected == 0 || param == 0 {
		t.Fatalf("could not find how image rejections (%v) and notebook refusals (%v) are mapped", rejected, param)
	}

	names := make([]string, 0, len(files))
	for name := range files {
		names = append(names, name)
	}
	sort.Strings(names)

	var uses []javaUse
	for _, name := range names {
		if name == "common/error/ErrorReasons.java" {
			continue
		}
		src := files[name]
		for _, part := range javaStatements(src) {
			start, stmt := part.start, part.text
			for _, m := range javaReasonUse.FindAllStringSubmatch(stmt, -1) {
				where := name + ": " + strings.Join(strings.Fields(stmt), " ")
				if len(where) > 200 {
					where = where[:200] + "..."
				}
				var code connect.Code
				switch {
				case strings.Contains(stmt, ".because("):
					code = becauseCode(t, src[:start], stmt, where)
				case strings.Contains(stmt, "new MissingFamilyException("):
					code = exceptions["MissingFamilyException"]
				case name == "common/error/ResourceNotFoundException.java":
					code = exceptions["ResourceNotFoundException"]
				case strings.Contains(stmt, "new Rejected("):
					code = rejected
				case strings.Contains(stmt, "notebookWith("):
					code = param
				case javaConnectCode.MatchString(stmt):
					code = javaCode(t, javaConnectCode.FindStringSubmatch(stmt)[1])
				default:
					t.Fatalf("unclassified use of ErrorReasons.%s in %s", m[1], where)
				}
				uses = append(uses, javaUse{constant: m[1], code: code, where: where})
			}
		}
	}
	return uses
}

var (
	javaConstructed = regexp.MustCompile(`new ConnectException\(ConnectCode\.([A-Z_]+)`)
	javaBecauseOn   = regexp.MustCompile(`\b([a-z]\w*)\.because\(`)
)

func becauseCode(t *testing.T, before, stmt, where string) connect.Code {
	t.Helper()
	constructed := javaConstructed.FindAllStringSubmatch(stmt, -1)
	factories := javaFactory.FindAllStringSubmatch(stmt, -1)
	switch {
	case len(constructed) > 0 && len(factories) > 0:
		t.Fatalf("both a constructor and a factory in %s", where)
	case len(constructed) > 0:
		return javaCode(t, constructed[len(constructed)-1][1])
	case len(factories) > 0:
		return factoryCode(t, factories[len(factories)-1][1])
	}
	target := javaBecauseOn.FindStringSubmatch(stmt)
	if target == nil {
		t.Fatalf("no ConnectException is built in %s", where)
	}
	assigned := regexp.MustCompile(`\b`+regexp.QuoteMeta(target[1])+
		`\s*=\s*(?:ConnectException\.([a-z][A-Za-z]+)\(|new ConnectException\(ConnectCode\.([A-Z_]+))`).
		FindAllStringSubmatch(before, -1)
	if len(assigned) == 0 {
		t.Fatalf("%s.because has no ConnectException assigned before it in %s", target[1], where)
	}
	last := assigned[len(assigned)-1]
	if last[1] != "" {
		return factoryCode(t, last[1])
	}
	return javaCode(t, last[2])
}

func TestReasonTableMatchesTheJavaService(t *testing.T) {
	files := readJava(t)
	reasons := javaReasons(t, files)

	javaValues := map[string]bool{}
	for _, value := range reasons {
		javaValues[value] = true
		if _, ok := ReasonCode(value); !ok {
			t.Errorf("Java reason %q is missing from the Go table", value)
		}
	}
	for reason := range Reasons() {
		if !javaValues[reason] {
			t.Errorf("Go reason %q is not a Java reason", reason)
		}
	}

	seen := map[string]connect.Code{}
	for _, use := range javaUses(t, files) {
		value, ok := reasons[use.constant]
		if !ok {
			t.Errorf("ErrorReasons.%s is not a declared reason (%s)", use.constant, use.where)
			continue
		}
		if prev, ok := seen[value]; ok && prev != use.code {
			t.Errorf("Java sends %q with both %v and %v", value, prev, use.code)
		}
		seen[value] = use.code
		if got, _ := ReasonCode(value); got != use.code {
			t.Errorf("reason %q: Go code %v, Java code %v (%s)", value, got, use.code, use.where)
		}
	}
	for _, value := range reasons {
		if _, ok := seen[value]; !ok {
			t.Errorf("Java declares %q but never sends it", value)
		}
	}
}

func TestTooLongParamsMatchJava(t *testing.T) {
	files := readJava(t)
	src := files["common/error/ErrorReasons.java"]
	if !strings.Contains(src, `Map.of("field", field, "max", Integer.toString(max))`) {
		t.Fatal("ErrorReasons.tooLong no longer builds {field, max}")
	}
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

func TestNamedRefusalsMatchJavaMessages(t *testing.T) {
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
	files := readJava(t)
	all := strings.Join(mapValues(files), "\n")
	for _, c := range cases {
		reason, _, _ := rpc.ReasonOf(c.err)
		if c.err.Code() != c.code || reason != c.reason || c.err.Message() != c.message {
			t.Errorf("%v %q %q, want %v %q %q", c.err.Code(), reason, c.err.Message(), c.code, c.reason, c.message)
		}
		if !strings.Contains(all, `"`+c.message+`"`) {
			t.Errorf("Java never sends the message %q", c.message)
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

type javaStatement struct {
	start int
	text  string
}

func javaStatements(src string) []javaStatement {
	var out []javaStatement
	start := 0
	var quote byte
	for i := 0; i < len(src); i++ {
		c := src[i]
		switch {
		case quote != 0 && c == '\\':
			i++
		case quote != 0 && c == quote:
			quote = 0
		case quote != 0:
		case c == '/' && strings.HasPrefix(src[i:], "//"):
			if end := strings.IndexByte(src[i:], '\n'); end >= 0 {
				i += end
			} else {
				i = len(src)
			}
		case c == '/' && strings.HasPrefix(src[i:], "/*"):
			if end := strings.Index(src[i+2:], "*/"); end >= 0 {
				i += end + 3
			} else {
				i = len(src)
			}
		case c == '"' || c == '\'':
			quote = c
		case c == ';':
			out = append(out, javaStatement{start: start, text: src[start:i]})
			start = i + 1
		}
	}
	return append(out, javaStatement{start: start, text: src[start:]})
}

func mapValues(m map[string]string) []string {
	out := make([]string, 0, len(m))
	for _, v := range m {
		out = append(out, v)
	}
	return out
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
