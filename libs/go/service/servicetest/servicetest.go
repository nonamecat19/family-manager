package servicetest

import (
	"context"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
)

func WithClaims(ctx context.Context, user, family string, generation int64) context.Context {
	return fmauth.WithClaims(ctx, &fmauth.Claims{UserID: user, FamilyID: family, MembershipGeneration: generation})
}

func WithFullClaims(ctx context.Context, c fmauth.Claims) context.Context {
	return fmauth.WithClaims(ctx, &c)
}
