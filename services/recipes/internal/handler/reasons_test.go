package handler

import (
	"context"
	"strconv"
	"strings"
	"testing"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
	recipesv1 "github.com/nnc/family-manager/sdk/go/recipes/v1"
)

func wantReason(t *testing.T, err error, code connect.Code, reason string) map[string]string {
	t.Helper()
	got, params, _ := rpc.ReasonOf(err)
	if connect.CodeOf(err) != code || got != reason {
		t.Fatalf("error = %v with reason %q, want %v %q", err, got, code, reason)
	}
	return params
}

func TestAccessRefusalsCarryReasons(t *testing.T) {
	h, _, _ := newTestHandler()

	_, err := h.CreateRecipe(withClaims(context.Background(), testUser, ""),
		connect.NewRequest(&recipesv1.CreateRecipeRequest{Title: "Borscht"}))
	wantReason(t, err, connect.CodeFailedPrecondition, rpc.ReasonNoFamily)

	_, err = h.GetRecipe(withClaims(context.Background(), testUser, testFamily),
		connect.NewRequest(&recipesv1.GetRecipeRequest{RecipeId: testUser}))
	wantReason(t, err, connect.CodeNotFound, "recipe_not_found")
}

func TestInputRefusalsCarryReasons(t *testing.T) {
	h, _, _ := newTestHandler()
	ctx := withClaims(context.Background(), testUser, testFamily)
	create := func(title string) error {
		_, err := h.CreateRecipe(ctx, connect.NewRequest(&recipesv1.CreateRecipeRequest{Title: title}))
		return err
	}

	wantReason(t, create(" "), connect.CodeInvalidArgument, rpc.ReasonTitleRequired)
	params := wantReason(t, create(strings.Repeat("я", maxTitleRunes+1)),
		connect.CodeInvalidArgument, rpc.ReasonTextTooLong)
	if params[rpc.ParamField] != "title" || params[rpc.ParamMax] != strconv.Itoa(maxTitleRunes) {
		t.Errorf("params = %v", params)
	}
}
