package handler

import (
	"context"
	"errors"
	"testing"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
	recipesv1 "github.com/nnc/family-manager/sdk/go/recipes/v1"
	"github.com/nnc/family-manager/services/recipes/db"
)

func memberRevisionKey(family, user pgtype.UUID) string {
	return pgconv.UUIDString(family) + "|" + pgconv.UUIDString(user)
}

func (s *fakeStore) ApplyMemberRevision(_ context.Context, arg db.ApplyMemberRevisionParams) (int64, error) {
	if err := s.fail("ApplyMemberRevision"); err != nil {
		return 0, err
	}
	k := memberRevisionKey(arg.FamilyID, arg.UserID)
	if current, ok := s.memberRevisions[k]; ok && current.Revision >= arg.Revision {
		return 0, nil
	}
	s.memberRevisions[k] = db.GetMemberRevisionRow{Revision: arg.Revision, Removed: arg.Removed}
	return 1, nil
}

func (s *fakeStore) GetMemberRevision(_ context.Context, arg db.GetMemberRevisionParams) (db.GetMemberRevisionRow, error) {
	if err := s.fail("GetMemberRevision"); err != nil {
		return db.GetMemberRevisionRow{}, err
	}
	row, ok := s.memberRevisions[memberRevisionKey(arg.FamilyID, arg.UserID)]
	if !ok {
		return db.GetMemberRevisionRow{}, pgx.ErrNoRows
	}
	return row, nil
}

func memberWithGeneration(generation int64) context.Context {
	return fmauth.WithClaims(context.Background(), &fmauth.Claims{
		UserID: testUser, FamilyID: testFamily, MembershipGeneration: generation,
	})
}

func recordRevision(store *fakeStore, revision int64, removed bool) {
	store.memberRevisions[memberRevisionKey(pgconv.MustUUID(testFamily), pgconv.MustUUID(testUser))] = db.GetMemberRevisionRow{
		Revision: revision, Removed: removed,
	}
}

func wantMembershipStale(t *testing.T, err error) {
	t.Helper()
	reason, _, _ := rpc.ReasonOf(err)
	if connect.CodeOf(err) != connect.CodeFailedPrecondition || reason != rpc.ReasonMembershipStale {
		t.Fatalf("err = %v with reason %q, want failed_precondition membership_stale", err, reason)
	}
}

func TestRemovedMemberTokenIsRefused(t *testing.T) {
	h, store, _ := newTestHandler()
	created, err := h.CreateRecipe(memberWithGeneration(3), connect.NewRequest(&recipesv1.CreateRecipeRequest{Title: "Борщ"}))
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	recordRevision(store, 4, true)

	_, err = h.GetRecipe(memberWithGeneration(3), connect.NewRequest(&recipesv1.GetRecipeRequest{
		RecipeId: created.Msg.GetRecipe().GetId(),
	}))
	wantMembershipStale(t, err)

	_, err = h.DeleteRecipe(memberWithGeneration(3), connect.NewRequest(&recipesv1.DeleteRecipeRequest{
		RecipeId: created.Msg.GetRecipe().GetId(),
	}))
	wantMembershipStale(t, err)
	if _, ok := store.recipes[created.Msg.GetRecipe().GetId()]; !ok {
		t.Fatal("a removed member's old token deleted a family recipe")
	}

	_, err = h.ListRecipes(memberWithGeneration(0), connect.NewRequest(&recipesv1.ListRecipesRequest{}))
	wantMembershipStale(t, err)
}

func TestTokenMintedAfterRejoiningIsAccepted(t *testing.T) {
	h, store, _ := newTestHandler()
	recordRevision(store, 4, true)

	if _, err := h.ListRecipes(memberWithGeneration(5), connect.NewRequest(&recipesv1.ListRecipesRequest{})); err != nil {
		t.Fatalf("a token minted after rejoining was refused: %v", err)
	}
	recordRevision(store, 5, false)
	if _, err := h.ListRecipes(memberWithGeneration(5), connect.NewRequest(&recipesv1.ListRecipesRequest{})); err != nil {
		t.Fatalf("a current member was refused: %v", err)
	}
}

func TestMemberWithoutRevisionRowIsAccepted(t *testing.T) {
	h, _, _ := newTestHandler()

	if _, err := h.ListRecipes(memberWithGeneration(0), connect.NewRequest(&recipesv1.ListRecipesRequest{})); err != nil {
		t.Fatalf("a member the projection has not seen yet was refused: %v", err)
	}
}

func TestJoinedRevisionNewerThanTheTokenIsAccepted(t *testing.T) {
	h, store, _ := newTestHandler()
	recordRevision(store, 9, false)

	if _, err := h.ListRecipes(memberWithGeneration(2), connect.NewRequest(&recipesv1.ListRecipesRequest{})); err != nil {
		t.Fatalf("a member whose latest change is a join was refused: %v", err)
	}
}

func TestRevisionLookupFailureIsInternal(t *testing.T) {
	h, store, _ := newTestHandler()
	store.failOn["GetMemberRevision"] = errors.New("connection lost")

	_, err := h.ListRecipes(memberWithGeneration(1), connect.NewRequest(&recipesv1.ListRecipesRequest{}))
	if connect.CodeOf(err) != connect.CodeInternal {
		t.Fatalf("err = %v, want internal", err)
	}
}
