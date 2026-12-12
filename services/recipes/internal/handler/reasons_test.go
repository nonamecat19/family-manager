package handler

import (
	"context"
	"strconv"
	"strings"
	"testing"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/libs/go/rpc/rpctest"
	recipesv1 "github.com/nnc/family-manager/sdk/go/recipes/v1"
)

func TestAccessRefusalsCarryReasons(t *testing.T) {
	h, _, _ := newTestHandler()

	_, err := h.CreateRecipe(withClaims(context.Background(), testUser, ""),
		connect.NewRequest(&recipesv1.CreateRecipeRequest{Title: "Borscht"}))
	rpctest.WantReason(t, err, connect.CodeFailedPrecondition, rpc.ReasonNoFamily)

	_, err = h.GetRecipe(withClaims(context.Background(), testUser, testFamily),
		connect.NewRequest(&recipesv1.GetRecipeRequest{RecipeId: testUser}))
	rpctest.WantReason(t, err, connect.CodeNotFound, "recipe_not_found")
}

func TestInputRefusalsCarryReasons(t *testing.T) {
	h, _, _ := newTestHandler()
	ctx := withClaims(context.Background(), testUser, testFamily)
	create := func(title string) error {
		_, err := h.CreateRecipe(ctx, connect.NewRequest(&recipesv1.CreateRecipeRequest{Title: title}))
		return err
	}

	rpctest.WantReason(t, create(" "), connect.CodeInvalidArgument, rpc.ReasonTitleRequired)
	params := rpctest.WantReason(t, create(strings.Repeat("я", maxTitleRunes+1)),
		connect.CodeInvalidArgument, rpc.ReasonTextTooLong)
	if params[rpc.ParamField] != "title" || params[rpc.ParamMax] != strconv.Itoa(maxTitleRunes) {
		t.Errorf("params = %v", params)
	}
}
