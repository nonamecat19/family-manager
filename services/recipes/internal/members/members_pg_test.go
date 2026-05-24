package members_test

import (
	"context"
	"os"
	"testing"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/protobuf/proto"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/rpc"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	recipesv1 "github.com/nnc/family-manager/sdk/go/recipes/v1"
	dbfs "github.com/nnc/family-manager/services/recipes/internal/db"
	"github.com/nnc/family-manager/services/recipes/internal/handler"
	"github.com/nnc/family-manager/services/recipes/internal/members"
	"github.com/nnc/family-manager/services/recipes/internal/store"
)

func TestRemovedMemberIsRefusedAgainstPostgres(t *testing.T) {
	url := os.Getenv("RECIPES_TEST_DATABASE_URL")
	if url == "" {
		if os.Getenv("REQUIRE_INTEGRATION") != "" {
			t.Fatal("RECIPES_TEST_DATABASE_URL not set")
		}
		t.Skip("RECIPES_TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if _, err := database.Migrate(ctx, pool, dbfs.Migrations, dbfs.MigrationsDir); err != nil {
		t.Fatal(err)
	}
	var family, user, owner string
	if err := pool.QueryRow(ctx,
		"SELECT gen_random_uuid()::text, gen_random_uuid()::text, gen_random_uuid()::text").Scan(&family, &user, &owner); err != nil {
		t.Fatal(err)
	}

	st := store.New(pool)
	h := handler.New(handler.Options{Queries: st.Queries(), Tx: st})
	projection := members.New(st.Queries(), nil)
	token := func(userID string, generation int64) context.Context {
		return fmauth.WithClaims(ctx, &fmauth.Claims{UserID: userID, FamilyID: family, MembershipGeneration: generation})
	}
	event := func(subject events.Subject, revision int64) {
		t.Helper()
		var msg proto.Message = &familyv1.MemberJoinedEvent{FamilyId: family, UserId: user, Revision: revision}
		if subject == events.SubjectFamilyMemberRemoved {
			msg = &familyv1.MemberRemovedEvent{FamilyId: family, UserId: user, Revision: revision}
		}
		payload, err := proto.Marshal(msg)
		if err != nil {
			t.Fatal(err)
		}
		if err := projection.Handle(ctx, subject, payload); err != nil {
			t.Fatalf("%s %d: %v", subject, revision, err)
		}
	}
	list := func(userID string, generation int64) error {
		_, err := h.ListRecipes(token(userID, generation), connect.NewRequest(&recipesv1.ListRecipesRequest{}))
		return err
	}
	wantStale := func(err error) {
		t.Helper()
		reason, _, _ := rpc.ReasonOf(err)
		if connect.CodeOf(err) != connect.CodeFailedPrecondition || reason != rpc.ReasonMembershipStale {
			t.Fatalf("err = %v, want failed_precondition membership_stale", err)
		}
	}

	if err := list(user, 3); err != nil {
		t.Fatalf("no revision row yet: %v", err)
	}
	created, err := h.CreateRecipe(token(owner, 1), connect.NewRequest(&recipesv1.CreateRecipeRequest{Title: "Вареники"}))
	if err != nil {
		t.Fatal(err)
	}
	recipeID := created.Msg.GetRecipe().GetId()

	event(events.SubjectFamilyMemberJoined, 3)
	if err := list(user, 3); err != nil {
		t.Fatalf("current member: %v", err)
	}

	event(events.SubjectFamilyMemberRemoved, 4)
	wantStale(list(user, 3))
	_, err = h.DeleteRecipe(token(user, 3), connect.NewRequest(&recipesv1.DeleteRecipeRequest{RecipeId: recipeID}))
	wantStale(err)
	if _, err := h.GetRecipe(token(owner, 1), connect.NewRequest(&recipesv1.GetRecipeRequest{RecipeId: recipeID})); err != nil {
		t.Fatalf("the recipe should still be there: %v", err)
	}
	if err := list(owner, 1); err != nil {
		t.Fatalf("another member was refused: %v", err)
	}

	event(events.SubjectFamilyMemberJoined, 3)
	event(events.SubjectFamilyMemberRemoved, 4)
	wantStale(list(user, 3))

	if err := list(user, 5); err != nil {
		t.Fatalf("token minted after rejoining, before the join event arrived: %v", err)
	}
	event(events.SubjectFamilyMemberJoined, 5)
	if err := list(user, 5); err != nil {
		t.Fatalf("token minted after rejoining: %v", err)
	}
	event(events.SubjectFamilyMemberRemoved, 4)
	if err := list(user, 5); err != nil {
		t.Fatalf("a late removal ended a newer membership: %v", err)
	}

	event(events.SubjectFamilyMemberRemoved, 6)
	wantStale(list(user, 5))
}
