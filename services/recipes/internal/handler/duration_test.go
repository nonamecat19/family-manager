package handler

import (
	"context"
	"math"
	"testing"

	"connectrpc.com/connect"

	recipesv1 "github.com/nnc/family-manager/sdk/go/recipes/v1"
)

func TestRecipeDurationsOutOfRangeAreRefused(t *testing.T) {
	h, store, _ := newTestHandler()
	ctx := withClaims(context.Background(), testUser, testFamily)

	existing, err := h.CreateRecipe(ctx, connect.NewRequest(&recipesv1.CreateRecipeRequest{Title: "Borsch"}))
	if err != nil {
		t.Fatalf("CreateRecipe: %v", err)
	}
	before := len(store.recipes)

	cases := map[string]*recipesv1.CreateRecipeRequest{
		"prep too long":     {Title: "x", PrepSeconds: maxDurationSeconds + 1},
		"cook too long":     {Title: "x", CookSeconds: maxDurationSeconds + 1},
		"both at int32 max": {Title: "x", PrepSeconds: math.MaxInt32, CookSeconds: math.MaxInt32},
		"negative prep":     {Title: "x", PrepSeconds: -1},
		"negative cook":     {Title: "x", CookSeconds: -1},
		"step too long":     {Title: "x", Steps: []*recipesv1.Step{{Position: 1, Instruction: "wait", DurationSeconds: maxDurationSeconds + 1}}},
		"negative step":     {Title: "x", Steps: []*recipesv1.Step{{Position: 1, Instruction: "wait", DurationSeconds: -5}}},
	}
	for name, req := range cases {
		t.Run(name, func(t *testing.T) {
			_, err := h.CreateRecipe(ctx, connect.NewRequest(req))
			if connect.CodeOf(err) != connect.CodeInvalidArgument {
				t.Errorf("CreateRecipe: error = %v, want invalid_argument", err)
			}
			_, err = h.UpdateRecipe(ctx, connect.NewRequest(&recipesv1.UpdateRecipeRequest{
				RecipeId: existing.Msg.GetRecipe().GetId(), Title: req.GetTitle(),
				PrepSeconds: req.GetPrepSeconds(), CookSeconds: req.GetCookSeconds(), Steps: req.GetSteps(),
			}))
			if connect.CodeOf(err) != connect.CodeInvalidArgument {
				t.Errorf("UpdateRecipe: error = %v, want invalid_argument", err)
			}
		})
	}
	if len(store.recipes) != before {
		t.Errorf("recipes = %d, want %d: a refused recipe was stored", len(store.recipes), before)
	}

	if _, err := h.CreateRecipe(ctx, connect.NewRequest(&recipesv1.CreateRecipeRequest{
		Title: "Sourdough", PrepSeconds: maxDurationSeconds, CookSeconds: maxDurationSeconds,
		Steps: []*recipesv1.Step{{Position: 1, Instruction: "proof", DurationSeconds: maxDurationSeconds}},
	})); err != nil {
		t.Fatalf("CreateRecipe at the limit: %v", err)
	}
}
