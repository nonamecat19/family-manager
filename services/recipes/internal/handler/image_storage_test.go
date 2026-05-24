package handler

import (
	"context"
	"errors"
	"io"
	"testing"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
	recipesv1 "github.com/nnc/family-manager/sdk/go/recipes/v1"
)

type downImages struct{}

func (downImages) Put(context.Context, string, string, io.Reader, int64, string) (string, error) {
	return "", errors.New("dial tcp 10.0.0.9:9000: connect: connection refused")
}

func TestImageUploadWithStorageDownIsUnavailable(t *testing.T) {
	store := newFakeStore()
	h := New(Options{Queries: store, Tx: store, Images: downImages{}})
	ctx := withClaims(context.Background(), testUser, testFamily)

	created, err := h.CreateRecipe(ctx, connect.NewRequest(&recipesv1.CreateRecipeRequest{Title: "Borsch"}))
	if err != nil {
		t.Fatalf("CreateRecipe: %v", err)
	}
	_, err = h.UploadRecipeImage(ctx, connect.NewRequest(&recipesv1.UploadRecipeImageRequest{
		RecipeId: created.Msg.GetRecipe().GetId(), ImageData: []byte{0x89, 'P', 'N', 'G'}, ContentType: "image/png",
	}))
	reason, _, _ := rpc.ReasonOf(err)
	if connect.CodeOf(err) != connect.CodeUnavailable || reason != rpc.ReasonImageStorageUnavailable {
		t.Fatalf("error = %v (reason %q), want unavailable %q", err, reason, rpc.ReasonImageStorageUnavailable)
	}
	if got := store.recipes[created.Msg.GetRecipe().GetId()].ImageUrl; got != "" {
		t.Errorf("image_url = %q, want it left empty", got)
	}
}
