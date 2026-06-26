package caller

import (
	"context"
	"errors"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgtype"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
)

var ErrNoChecker = errors.New("caller: membership check configured without a checker")

type Refusal struct {
	Code    connect.Code
	Reason  string
	Message string
}

func (r Refusal) Err() *connect.Error {
	if r.Reason == "" {
		return connect.NewError(r.Code, errors.New(r.Message))
	}
	return rpc.NewError(r.Code, r.Reason, errors.New(r.Message), nil)
}

type Refusals struct {
	NoClaims     *Refusal
	NoSubject    *Refusal
	NoFamily     *Refusal
	BadFamily    *Refusal
	BadSubject   *Refusal
	SubjectFirst bool
	Blank        func(string) bool
	ParseUUID    func(string) (pgtype.UUID, error)
	Membership   *Membership
}

type Checker interface {
	Ended(ctx context.Context, family, user pgtype.UUID, generation int64) (bool, error)
}

type Membership struct {
	Checker      Checker
	Stale        Refusal
	LookupFailed func(ctx context.Context, err error) error
}

type Caller struct {
	Claims     *fmauth.Claims
	UserID     string
	FamilyID   string
	User       pgtype.UUID
	Family     pgtype.UUID
	Generation int64
}

func FromClaims(ctx context.Context, r Refusals) (Caller, error) {
	claims, err := fmauth.Require(ctx)
	if err != nil {
		if r.NoClaims != nil {
			return Caller{}, r.NoClaims.Err()
		}
		return Caller{}, err
	}
	blank := r.Blank
	if blank == nil {
		blank = func(s string) bool { return s == "" }
	}
	parse := r.ParseUUID
	if parse == nil {
		parse = pgconv.UUID
	}

	if r.NoSubject != nil && blank(claims.UserID) {
		return Caller{}, r.NoSubject.Err()
	}
	if r.NoFamily != nil && blank(claims.FamilyID) {
		return Caller{}, r.NoFamily.Err()
	}

	c := Caller{
		Claims:     claims,
		UserID:     claims.UserID,
		FamilyID:   claims.FamilyID,
		Generation: claims.MembershipGeneration,
	}
	subjectOK, familyOK := true, true
	parseSubject := func() error {
		user, err := parse(claims.UserID)
		if err != nil {
			subjectOK = false
			if r.BadSubject != nil {
				return r.BadSubject.Err()
			}
			return nil
		}
		c.User = user
		return nil
	}
	parseFamily := func() error {
		family, err := parse(claims.FamilyID)
		if err != nil {
			familyOK = false
			if r.BadFamily != nil {
				return r.BadFamily.Err()
			}
			return nil
		}
		c.Family = family
		return nil
	}
	steps := []func() error{parseFamily, parseSubject}
	if r.SubjectFirst {
		steps = []func() error{parseSubject, parseFamily}
	}
	for _, step := range steps {
		if err := step(); err != nil {
			return Caller{}, err
		}
	}

	m := r.Membership
	if m == nil || !subjectOK || !familyOK || !c.Family.Valid {
		return c, nil
	}
	if m.Checker == nil {
		return Caller{}, ErrNoChecker
	}
	ended, err := m.Checker.Ended(ctx, c.Family, c.User, claims.MembershipGeneration)
	if err != nil {
		if m.LookupFailed != nil {
			if failed := m.LookupFailed(ctx, err); failed != nil {
				return Caller{}, failed
			}
		}
		return Caller{}, err
	}
	if ended {
		return Caller{}, m.Stale.Err()
	}
	return c, nil
}
