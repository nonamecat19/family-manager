package handler

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"

	"connectrpc.com/connect"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	recipesv1 "github.com/nnc/family-manager/sdk/go/recipes/v1"
	"github.com/nnc/family-manager/services/recipes/db"
)

const otherFamily = "00000000-0000-4000-8000-000000000099"

func TestSubcategoryFamilyIsolation(t *testing.T) {
	h, store, _ := newTestHandler()
	cat := db.RecipeCategory{ID: pgconv.MustUUID(newUUID()), FamilyID: pgconv.MustUUID(otherFamily)}
	store.categories[pgconv.UUIDString(cat.ID)] = cat
	sub := db.RecipeSubcategory{ID: pgconv.MustUUID(newUUID()), CategoryID: cat.ID, FamilyID: cat.FamilyID, Name: "Private"}
	store.subcategories[pgconv.UUIDString(sub.ID)] = sub
	ctx := withClaims(context.Background(), testUser, testFamily)
	_, err := h.CreateSubcategory(ctx, connect.NewRequest(&recipesv1.CreateSubcategoryRequest{CategoryId: pgconv.UUIDString(cat.ID), Name: "Intruder"}))
	if connect.CodeOf(err) != connect.CodeNotFound || len(store.subcategories) != 1 {
		t.Fatalf("foreign category accepted: error=%v subcategories=%d", err, len(store.subcategories))
	}
	for _, family := range []string{testFamily, otherFamily} {
		resp, err := h.ListSubcategories(withClaims(context.Background(), testUser, family), connect.NewRequest(&recipesv1.ListSubcategoriesRequest{CategoryId: pgconv.UUIDString(cat.ID)}))
		if err != nil {
			t.Fatal(err)
		}
		want := 0
		if family == otherFamily {
			want = 1
		}
		if len(resp.Msg.Subcategories) != want {
			t.Fatalf("family %s got %d subcategories, want %d", family, len(resp.Msg.Subcategories), want)
		}
	}
	_, err = h.ListSubcategories(context.Background(), connect.NewRequest(&recipesv1.ListSubcategoriesRequest{CategoryId: pgconv.UUIDString(cat.ID)}))
	if connect.CodeOf(err) != connect.CodeUnauthenticated {
		t.Fatalf("anonymous list error=%v", err)
	}
}

func TestRecipeTaxonomyIsolation(t *testing.T) {
	for _, update := range []bool{false, true} {
		for _, scenario := range []string{"foreign category", "foreign subcategory", "mismatched subcategory", "subcategory without category", "missing category", "valid taxonomy"} {
			t.Run(scenario+map[bool]string{false: " create", true: " update"}[update], func(t *testing.T) {
				h, store, _ := newTestHandler()
				ctx := withClaims(context.Background(), testUser, testFamily)
				cat := db.RecipeCategory{ID: pgconv.MustUUID(newUUID()), FamilyID: pgconv.MustUUID(testFamily)}
				sub := db.RecipeSubcategory{ID: pgconv.MustUUID(newUUID()), CategoryID: cat.ID, FamilyID: cat.FamilyID}
				wantCode := connect.CodeNotFound
				switch scenario {
				case "foreign category":
					cat.FamilyID = pgconv.MustUUID(otherFamily)
				case "foreign subcategory":
					sub.FamilyID = pgconv.MustUUID(otherFamily)
				case "mismatched subcategory":
					sub.CategoryID = pgconv.MustUUID(newUUID())
					wantCode = connect.CodeInvalidArgument
				case "subcategory without category":
					wantCode = connect.CodeInvalidArgument
				}
				if scenario != "missing category" {
					store.categories[pgconv.UUIDString(cat.ID)] = cat
				}
				store.subcategories[pgconv.UUIDString(sub.ID)] = sub
				catID, subID := pgconv.UUIDString(cat.ID), pgconv.UUIDString(sub.ID)
				if scenario == "subcategory without category" {
					catID = ""
				}
				recipe := db.Recipe{ID: pgconv.MustUUID(newUUID()), FamilyID: pgconv.MustUUID(testFamily), Title: "Original"}
				var err error
				if update {
					store.recipes[pgconv.UUIDString(recipe.ID)] = recipe
					_, err = h.UpdateRecipe(ctx, connect.NewRequest(&recipesv1.UpdateRecipeRequest{RecipeId: pgconv.UUIDString(recipe.ID), Title: "Changed", CategoryId: catID, SubcategoryId: subID}))
				} else {
					_, err = h.CreateRecipe(ctx, connect.NewRequest(&recipesv1.CreateRecipeRequest{Title: "Changed", CategoryId: catID, SubcategoryId: subID}))
				}
				if scenario == "valid taxonomy" {
					if err != nil {
						t.Fatal(err)
					}
					return
				}
				if connect.CodeOf(err) != wantCode {
					t.Fatalf("error=%v want %s", err, wantCode)
				}
				if update && store.recipes[pgconv.UUIDString(recipe.ID)].Title != "Original" {
					t.Fatal("invalid update modified recipe")
				}
				if !update && len(store.recipes) != 0 {
					t.Fatal("invalid create stored recipe")
				}
				if len(store.outboxSubjects) != 0 {
					t.Fatal("invalid write emitted event")
				}
			})
		}
	}
}

func TestFavoritesRespectCurrentFamilyAndBatchDetails(t *testing.T) {
	h, store, _ := newTestHandler()
	for _, family := range []string{testFamily, testFamily, otherFamily} {
		recipe := db.Recipe{ID: pgconv.MustUUID(newUUID()), FamilyID: pgconv.MustUUID(family), Title: "Favorite"}
		id := pgconv.UUIDString(recipe.ID)
		store.recipes[id] = recipe
		store.favorites[favKey(recipe.ID, pgconv.MustUUID(testUser))] = true
		store.ingredients[id] = []db.RecipeIngredient{{RecipeID: recipe.ID, Name: id}}
		store.steps[id] = []db.RecipeStep{{RecipeID: recipe.ID, Instruction: id}}
	}
	resp, err := h.ListFavorites(withClaims(context.Background(), testUser, testFamily), connect.NewRequest(&recipesv1.ListFavoritesRequest{}))
	if err != nil {
		t.Fatal(err)
	}
	if len(resp.Msg.Recipes) != 2 {
		t.Fatalf("got %d favorites, want 2", len(resp.Msg.Recipes))
	}
	for _, recipe := range resp.Msg.Recipes {
		if recipe.FamilyId != testFamily || len(recipe.Ingredients) != 1 || len(recipe.Steps) != 1 || recipe.Ingredients[0].Name != recipe.Id || recipe.Steps[0].Instruction != recipe.Id {
			t.Fatalf("wrong details: %v", recipe)
		}
	}
	if store.listIngredientsBatchCalls != 1 || store.listStepsBatchCalls != 1 {
		t.Fatalf("details not batched: ingredients=%d steps=%d", store.listIngredientsBatchCalls, store.listStepsBatchCalls)
	}
	_, err = h.ListFavorites(withClaims(context.Background(), testUser, ""), connect.NewRequest(&recipesv1.ListFavoritesRequest{}))
	if connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatalf("familyless list error=%v", err)
	}
}

func TestToggleFavoriteCountFailureRollsBack(t *testing.T) {
	for _, favorite := range []bool{false, true} {
		t.Run(map[bool]string{false: "add", true: "remove"}[favorite], func(t *testing.T) {
			h, store, _ := newTestHandler()
			recipe := db.Recipe{ID: pgconv.MustUUID(newUUID()), FamilyID: pgconv.MustUUID(testFamily)}
			if favorite {
				recipe.FavoriteCount = 1
			}
			id := pgconv.UUIDString(recipe.ID)
			key := favKey(recipe.ID, pgconv.MustUUID(testUser))
			store.recipes[id] = recipe
			store.favorites[key] = favorite
			op := "IncrementFavoriteCount"
			if favorite {
				op = "DecrementFavoriteCount"
			}
			store.failOn[op] = errBoom
			_, err := h.ToggleFavorite(withClaims(context.Background(), testUser, testFamily), connect.NewRequest(&recipesv1.ToggleFavoriteRequest{RecipeId: id}))
			if connect.CodeOf(err) != connect.CodeInternal {
				t.Fatalf("error=%v", err)
			}
			if store.favorites[key] != favorite || store.recipes[id].FavoriteCount != recipe.FavoriteCount {
				t.Fatal("failed count update changed favorite state")
			}
		})
	}
}

func TestToggleFavoriteConcurrentTransactions(t *testing.T) {
	h, store, _ := newTestHandler()
	recipe := db.Recipe{ID: pgconv.MustUUID(newUUID()), FamilyID: pgconv.MustUUID(testFamily)}
	id := pgconv.UUIDString(recipe.ID)
	store.recipes[id] = recipe
	ctx := withClaims(context.Background(), testUser, testFamily)
	var wg sync.WaitGroup
	errs := make(chan error, 20)
	for range 20 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := h.ToggleFavorite(ctx, connect.NewRequest(&recipesv1.ToggleFavoriteRequest{RecipeId: id}))
			errs <- err
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	if store.recipes[id].FavoriteCount != 0 || store.favorites[favKey(recipe.ID, pgconv.MustUUID(testUser))] {
		t.Fatal("even toggles did not restore initial favorite state")
	}
}

type failingTransaction struct {
	store *fakeStore
	after bool
}

func (tx failingTransaction) InTx(_ context.Context, fn func(db.Querier) error) error {
	if tx.after {
		undo := tx.store.snapshot()
		defer undo()
		tx.store.inTx = true
		defer func() { tx.store.inTx = false; tx.store.recipeLocked = false }()
		if err := fn(tx.store); err != nil {
			return err
		}
	}
	return errors.New("database private connection details")
}

func TestToggleFavoriteTransactionErrorsAreOpaque(t *testing.T) {
	for _, after := range []bool{false, true} {
		t.Run(map[bool]string{false: "begin", true: "commit"}[after], func(t *testing.T) {
			h, store, _ := newTestHandler()
			recipe := db.Recipe{ID: pgconv.MustUUID(newUUID()), FamilyID: pgconv.MustUUID(testFamily)}
			id := pgconv.UUIDString(recipe.ID)
			store.recipes[id] = recipe
			h.tx = failingTransaction{store: store, after: after}
			_, err := h.ToggleFavorite(withClaims(context.Background(), testUser, testFamily), connect.NewRequest(&recipesv1.ToggleFavoriteRequest{RecipeId: id}))
			if connect.CodeOf(err) != connect.CodeInternal || strings.Contains(err.Error(), "private connection") {
				t.Fatalf("transaction error leaked: %v", err)
			}
			if store.recipes[id].FavoriteCount != 0 || len(store.favorites) != 0 {
				t.Fatal("failed transaction changed favorite state")
			}
		})
	}
}

func TestToggleFavoriteRejectsForeignRecipe(t *testing.T) {
	h, store, _ := newTestHandler()
	recipe := db.Recipe{ID: pgconv.MustUUID(newUUID()), FamilyID: pgconv.MustUUID(otherFamily)}
	id := pgconv.UUIDString(recipe.ID)
	store.recipes[id] = recipe
	_, err := h.ToggleFavorite(withClaims(context.Background(), testUser, testFamily), connect.NewRequest(&recipesv1.ToggleFavoriteRequest{RecipeId: id}))
	if connect.CodeOf(err) != connect.CodeNotFound {
		t.Fatalf("foreign recipe error=%v", err)
	}
	if store.recipes[id].FavoriteCount != 0 || len(store.favorites) != 0 {
		t.Fatal("foreign recipe was favorited")
	}
}
