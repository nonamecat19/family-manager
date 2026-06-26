package caller_test

import (
	"context"
	"errors"
	"strings"
	"testing"

	"connectrpc.com/connect"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/libs/go/service/caller"
	"github.com/nnc/family-manager/libs/go/service/membership"
	"github.com/nnc/family-manager/libs/go/service/servicetest"
)

const (
	family = "00000000-0000-4000-8000-000000000001"
	user   = "00000000-0000-4000-8000-000000000002"
)

type want struct {
	code    connect.Code
	reason  string
	message string
}

type revisions struct {
	row   membership.Revision
	err   error
	calls int
	seen  [2]pgtype.UUID
}

func (r *revisions) lookup(_ context.Context, f, u pgtype.UUID) (membership.Revision, error) {
	r.calls++
	r.seen = [2]pgtype.UUID{f, u}
	return r.row, r.err
}

var errLookup = errors.New("connection reset")

func internal(_ context.Context, err error) error {
	return rpc.NewError(connect.CodeInternal, rpc.ReasonInternal, errors.New("internal error (ref pin-ref)"), nil)
}

var staleFinance = caller.Refusal{Code: connect.CodeFailedPrecondition, Reason: rpc.ReasonMembershipStale,
	Message: "this membership has ended; sign in again"}

func finance(r *revisions) caller.Refusals {
	return caller.Refusals{
		NoSubject:  &caller.Refusal{Code: connect.CodeUnauthenticated, Message: "token has no subject"},
		NoFamily:   &caller.Refusal{Code: connect.CodeFailedPrecondition, Reason: rpc.ReasonNoFamily, Message: "caller belongs to no family"},
		BadFamily:  &caller.Refusal{Code: connect.CodeUnauthenticated, Message: "token family_id is not a uuid"},
		BadSubject: &caller.Refusal{Code: connect.CodeUnauthenticated, Message: "token subject is not a uuid"},
		Membership: &caller.Membership{Checker: membership.Lookup(r.lookup), Stale: staleFinance, LookupFailed: internal},
	}
}

func recipesFamilyOf(r *revisions) caller.Refusals {
	f := finance(r)
	f.NoSubject = nil
	return f
}

func notifications() caller.Refusals {
	return caller.Refusals{
		BadSubject: &caller.Refusal{Code: connect.CodeUnauthenticated, Message: "token subject is not a user id"},
	}
}

func capture() caller.Refusals {
	noFamily := &caller.Refusal{Code: connect.CodePermissionDenied, Reason: rpc.ReasonNoFamily, Message: "caller has no family membership"}
	return caller.Refusals{
		NoClaims:     &caller.Refusal{Code: connect.CodeUnauthenticated, Message: "token has no usable subject"},
		NoSubject:    noFamily,
		NoFamily:     noFamily,
		SubjectFirst: true,
		BadSubject:   &caller.Refusal{Code: connect.CodePermissionDenied, Message: "caller has an invalid user id"},
		BadFamily:    &caller.Refusal{Code: connect.CodePermissionDenied, Message: "caller has an invalid family id"},
	}
}

func javaBlank(s string) bool { return strings.TrimSpace(s) == "" }

func javaUUID(s string) (pgtype.UUID, error) {
	if len(s) > 36 || strings.Count(s, "-") != 4 {
		return pgtype.UUID{}, errors.New("not a java uuid")
	}
	u, err := uuid.Parse(s)
	if err != nil {
		return pgtype.UUID{}, err
	}
	return pgtype.UUID{Bytes: u, Valid: true}, nil
}

type ended struct {
	ended bool
	err   error
	calls int
}

func (e *ended) Ended(context.Context, pgtype.UUID, pgtype.UUID, int64) (bool, error) {
	e.calls++
	return e.ended, e.err
}

func notes(m caller.Checker) caller.Refusals {
	r := caller.Refusals{
		NoSubject: &caller.Refusal{Code: connect.CodeFailedPrecondition, Message: "The access token carries no subject."},
		NoFamily:  &caller.Refusal{Code: connect.CodeFailedPrecondition, Reason: rpc.ReasonNoFamily, Message: "The caller belongs to no family yet."},
		BadFamily: &caller.Refusal{Code: connect.CodeFailedPrecondition, Message: "The family_id claim is not a UUID."},
		Blank:     javaBlank,
		ParseUUID: javaUUID,
	}
	if m != nil {
		r.Membership = &caller.Membership{
			Checker: m,
			Stale: caller.Refusal{Code: connect.CodeFailedPrecondition, Reason: rpc.ReasonMembershipStale,
				Message: "This family membership has ended; sign in again."},
			LookupFailed: internal,
		}
	}
	return r
}

func check(t *testing.T, got caller.Caller, err error, w *want) {
	t.Helper()
	if w == nil {
		if err != nil {
			t.Fatalf("error = %v, want the caller accepted", err)
		}
		return
	}
	if got != (caller.Caller{}) {
		t.Fatalf("a refused caller returned %+v", got)
	}
	var cerr *connect.Error
	if !errors.As(err, &cerr) {
		t.Fatalf("error = %v, want a connect error", err)
	}
	reason, _, _ := rpc.ReasonOf(err)
	if cerr.Code() != w.code || reason != w.reason || cerr.Message() != w.message {
		t.Fatalf("refusal = %v %q %q, want %v %q %q", cerr.Code(), reason, cerr.Message(), w.code, w.reason, w.message)
	}
}

func ctxWith(c *fmauth.Claims) context.Context {
	if c == nil {
		return context.Background()
	}
	return servicetest.WithFullClaims(context.Background(), *c)
}

func member(generation int64) *fmauth.Claims {
	return &fmauth.Claims{UserID: user, FamilyID: family, MembershipGeneration: generation}
}

type pinCase struct {
	name   string
	claims *fmauth.Claims
	row    membership.Revision
	err    error
	want   *want
	calls  int
}

func run(t *testing.T, cases []pinCase, build func(*revisions) caller.Refusals) {
	t.Helper()
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := &revisions{row: c.row, err: c.err}
			got, err := caller.FromClaims(ctxWith(c.claims), build(r))
			check(t, got, err, c.want)
			if r.calls != c.calls {
				t.Fatalf("revision lookups = %d, want %d", r.calls, c.calls)
			}
		})
	}
}

var (
	noClaims = &want{connect.CodeUnauthenticated, "", "auth: no verified claims on context"}
	stale    = &want{connect.CodeFailedPrecondition, rpc.ReasonMembershipStale, "this membership has ended; sign in again"}
	failed   = &want{connect.CodeInternal, rpc.ReasonInternal, "internal error (ref pin-ref)"}
)

func TestFinanceShape(t *testing.T) {
	run(t, []pinCase{
		{"no claims", nil, membership.Revision{}, nil, noClaims, 0},
		{"empty subject", &fmauth.Claims{FamilyID: family}, membership.Revision{}, nil,
			&want{connect.CodeUnauthenticated, "", "token has no subject"}, 0},
		{"empty subject and family", &fmauth.Claims{}, membership.Revision{}, nil,
			&want{connect.CodeUnauthenticated, "", "token has no subject"}, 0},
		{"empty family", &fmauth.Claims{UserID: user}, membership.Revision{}, nil,
			&want{connect.CodeFailedPrecondition, rpc.ReasonNoFamily, "caller belongs to no family"}, 0},
		{"non-uuid family", &fmauth.Claims{UserID: user, FamilyID: "family-1"}, membership.Revision{}, nil,
			&want{connect.CodeUnauthenticated, "", "token family_id is not a uuid"}, 0},
		{"non-uuid subject and family", &fmauth.Claims{UserID: "user-1", FamilyID: "family-1"}, membership.Revision{}, nil,
			&want{connect.CodeUnauthenticated, "", "token family_id is not a uuid"}, 0},
		{"non-uuid subject", &fmauth.Claims{UserID: "user-1", FamilyID: family}, membership.Revision{}, nil,
			&want{connect.CodeUnauthenticated, "", "token subject is not a uuid"}, 0},
		{"removed after the token", member(4), membership.Revision{Revision: 5, Removed: true}, nil, stale, 1},
		{"removed at the token's generation", member(5), membership.Revision{Revision: 5, Removed: true}, nil, nil, 1},
		{"removed before the token", member(6), membership.Revision{Revision: 5, Removed: true}, nil, nil, 1},
		{"joined after the token", member(4), membership.Revision{Revision: 5}, nil, nil, 1},
		{"no revision row", member(0), membership.Revision{}, pgx.ErrNoRows, nil, 1},
		{"wrapped no rows", member(0), membership.Revision{}, errors.Join(errors.New("get"), pgx.ErrNoRows), nil, 1},
		{"lookup error", member(4), membership.Revision{}, errLookup, failed, 1},
	}, finance)

	r := &revisions{}
	got, err := caller.FromClaims(ctxWith(&fmauth.Claims{UserID: user, FamilyID: family, MembershipGeneration: 3,
		Email: "a@example.com", Locale: "uk"}), finance(r))
	if err != nil {
		t.Fatal(err)
	}
	if got.UserID != user || got.FamilyID != family || got.Generation != 3 || got.Claims.Email != "a@example.com" ||
		pgconv.UUIDString(got.User) != user || pgconv.UUIDString(got.Family) != family {
		t.Fatalf("caller = %+v", got)
	}
	if pgconv.UUIDString(r.seen[0]) != family || pgconv.UUIDString(r.seen[1]) != user {
		t.Fatalf("lookup got family %v user %v", r.seen[0], r.seen[1])
	}
}

func TestRecipesFamilyOfShape(t *testing.T) {
	run(t, []pinCase{
		{"no claims", nil, membership.Revision{}, nil, noClaims, 0},
		{"empty subject is not refused", &fmauth.Claims{FamilyID: family}, membership.Revision{}, pgx.ErrNoRows, nil, 1},
		{"empty subject and family", &fmauth.Claims{}, membership.Revision{}, nil,
			&want{connect.CodeFailedPrecondition, rpc.ReasonNoFamily, "caller belongs to no family"}, 0},
		{"non-uuid family", &fmauth.Claims{UserID: user, FamilyID: "family-1"}, membership.Revision{}, nil,
			&want{connect.CodeUnauthenticated, "", "token family_id is not a uuid"}, 0},
		{"non-uuid subject", &fmauth.Claims{UserID: "user-1", FamilyID: family}, membership.Revision{}, nil,
			&want{connect.CodeUnauthenticated, "", "token subject is not a uuid"}, 0},
		{"removed after the token", member(4), membership.Revision{Revision: 5, Removed: true}, nil, stale, 1},
		{"removed at the token's generation", member(5), membership.Revision{Revision: 5, Removed: true}, nil, nil, 1},
		{"lookup error", member(4), membership.Revision{}, errLookup, failed, 1},
	}, recipesFamilyOf)
}

func TestNotificationsShape(t *testing.T) {
	cases := []struct {
		name   string
		claims *fmauth.Claims
		want   *want
		family bool
	}{
		{"no claims", nil, noClaims, false},
		{"empty subject is not refused", &fmauth.Claims{FamilyID: family}, nil, true},
		{"empty family leaves no family", &fmauth.Claims{UserID: user}, nil, false},
		{"non-uuid family is ignored", &fmauth.Claims{UserID: user, FamilyID: "family-1"}, nil, false},
		{"non-uuid subject", &fmauth.Claims{UserID: "user-1", FamilyID: family},
			&want{connect.CodeUnauthenticated, "", "token subject is not a user id"}, false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got, err := caller.FromClaims(ctxWith(c.claims), notifications())
			check(t, got, err, c.want)
			if c.want == nil && got.Family.Valid != c.family {
				t.Fatalf("family valid = %v, want %v", got.Family.Valid, c.family)
			}
		})
	}

	r := &revisions{row: membership.Revision{Revision: 5, Removed: true}}
	got, err := caller.FromClaims(ctxWith(member(4)), notifications())
	if err != nil {
		t.Fatal(err)
	}
	if got.Family.Valid {
		stale, err := membership.Ended(context.Background(), r.lookup, got.Family, got.User, got.Generation)
		if err != nil || !stale {
			t.Fatalf("Ended = %v, %v", stale, err)
		}
	}
	if r.calls != 1 {
		t.Fatalf("the service checks membership itself after validating the request: %d lookups", r.calls)
	}
}

func TestCaptureShape(t *testing.T) {
	noFamily := &want{connect.CodePermissionDenied, rpc.ReasonNoFamily, "caller has no family membership"}
	cases := []struct {
		name   string
		claims *fmauth.Claims
		want   *want
	}{
		{"no claims", nil, &want{connect.CodeUnauthenticated, "", "token has no usable subject"}},
		{"empty subject", &fmauth.Claims{FamilyID: family}, noFamily},
		{"empty family", &fmauth.Claims{UserID: user}, noFamily},
		{"non-uuid family", &fmauth.Claims{UserID: user, FamilyID: "family-1"},
			&want{connect.CodePermissionDenied, "", "caller has an invalid family id"}},
		{"non-uuid subject before family", &fmauth.Claims{UserID: "user-1", FamilyID: "family-1"},
			&want{connect.CodePermissionDenied, "", "caller has an invalid user id"}},
		{"member", member(5), nil},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got, err := caller.FromClaims(ctxWith(c.claims), capture())
			check(t, got, err, c.want)
		})
	}
}

func TestNotesShape(t *testing.T) {
	cases := []struct {
		name    string
		claims  *fmauth.Claims
		ended   ended
		want    *want
		calls   int
		hasUser bool
	}{
		{"no claims", nil, ended{}, noClaims, 0, false},
		{"blank subject", &fmauth.Claims{UserID: " \t", FamilyID: family}, ended{},
			&want{connect.CodeFailedPrecondition, "", "The access token carries no subject."}, 0, false},
		{"blank family", &fmauth.Claims{UserID: user, FamilyID: "  "}, ended{},
			&want{connect.CodeFailedPrecondition, rpc.ReasonNoFamily, "The caller belongs to no family yet."}, 0, false},
		{"non-uuid family", &fmauth.Claims{UserID: user, FamilyID: "family-1"}, ended{},
			&want{connect.CodeFailedPrecondition, "", "The family_id claim is not a UUID."}, 0, false},
		{"non-uuid subject is accepted without a membership check", &fmauth.Claims{UserID: "user-1", FamilyID: family},
			ended{ended: true}, nil, 0, false},
		{"ended", member(1), ended{ended: true},
			&want{connect.CodeFailedPrecondition, rpc.ReasonMembershipStale, "This family membership has ended; sign in again."}, 1, true},
		{"member", member(1), ended{}, nil, 1, true},
		{"check fails", member(1), ended{err: errLookup}, failed, 1, true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			e := c.ended
			got, err := caller.FromClaims(ctxWith(c.claims), notes(&e))
			check(t, got, err, c.want)
			if e.calls != c.calls {
				t.Fatalf("membership checks = %d, want %d", e.calls, c.calls)
			}
			if c.want == nil && got.User.Valid != c.hasUser {
				t.Fatalf("user valid = %v, want %v", got.User.Valid, c.hasUser)
			}
		})
	}
	got, err := caller.FromClaims(ctxWith(member(1)), notes(nil))
	if err != nil || !got.User.Valid {
		t.Fatalf("without a checker: %+v %v", got, err)
	}
}

func TestLookupErrorWithoutAHandlerIsReturned(t *testing.T) {
	r := &revisions{err: errLookup}
	refusals := finance(r)
	refusals.Membership.LookupFailed = nil
	if _, err := caller.FromClaims(ctxWith(member(1)), refusals); !errors.Is(err, errLookup) {
		t.Fatalf("error = %v, want the lookup error", err)
	}
}

func TestMembershipFailsClosed(t *testing.T) {
	r := &revisions{err: errLookup}
	refusals := finance(r)
	refusals.Membership.LookupFailed = func(context.Context, error) error { return nil }
	if got, err := caller.FromClaims(ctxWith(member(1)), refusals); !errors.Is(err, errLookup) || got != (caller.Caller{}) {
		t.Fatalf("a lookup handler returning nil must not accept the caller: %+v %v", got, err)
	}
	refusals.Membership = &caller.Membership{Stale: staleFinance}
	if got, err := caller.FromClaims(ctxWith(member(1)), refusals); !errors.Is(err, caller.ErrNoChecker) || got != (caller.Caller{}) {
		t.Fatalf("a membership check without a checker must refuse: %+v %v", got, err)
	}
	refusals.Membership = &caller.Membership{Checker: &ended{ended: true}}
	if _, err := caller.FromClaims(ctxWith(member(1)), refusals); err == nil {
		t.Fatal("a zero stale refusal must still refuse")
	}
}

func TestRefusalErr(t *testing.T) {
	plain := caller.Refusal{Code: connect.CodeUnauthenticated, Message: "token has no subject"}.Err()
	if reason, _, ok := rpc.ReasonOf(plain); ok || reason != "" || len(plain.Details()) != 0 {
		t.Fatalf("a plain refusal carries a reason: %q", reason)
	}
	reasoned := caller.Refusal{Code: connect.CodeFailedPrecondition, Reason: rpc.ReasonNoFamily, Message: "m"}.Err()
	if reason, _, _ := rpc.ReasonOf(reasoned); reason != rpc.ReasonNoFamily || reasoned.Message() != "m" {
		t.Fatalf("reasoned = %v %q", reasoned, reason)
	}
}

func TestServicetestWithClaims(t *testing.T) {
	ctx := servicetest.WithClaims(context.Background(), user, family, 7)
	claims, err := fmauth.Require(ctx)
	if err != nil || claims.UserID != user || claims.FamilyID != family || claims.MembershipGeneration != 7 {
		t.Fatalf("claims = %+v, %v", claims, err)
	}
	c := fmauth.Claims{UserID: user, Email: "a@example.com", Locale: "uk"}
	got, err := fmauth.Require(servicetest.WithFullClaims(context.Background(), c))
	if err != nil || *got != c {
		t.Fatalf("full claims = %+v, %v", got, err)
	}
}
