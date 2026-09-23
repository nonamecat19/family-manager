package handler

import (
	"bytes"
	"context"
	"io"
	"testing"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
	recipesv1 "github.com/nnc/family-manager/sdk/go/recipes/v1"
)

type keptImages struct {
	data map[string][]byte
}

func (k *keptImages) Put(_ context.Context, _, key string, r io.Reader, _ int64, _ string) (string, error) {
	b, err := io.ReadAll(r)
	if err != nil {
		return "", err
	}
	k.data[key] = b
	return "http://images.test/" + key, nil
}

var photoLocation = []byte("GPSLatitude=50.4501;GPSLongitude=30.5234")

func photoWithLocation() []byte {
	exif := append([]byte("Exif\x00\x00"), photoLocation...)
	out := []byte{0xff, 0xd8, 0xff, 0xe1, 0, byte(len(exif) + 2)}
	out = append(out, exif...)
	out = append(out, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0, 0x12, 0x34)
	return append(out, 0xff, 0xd9)
}

func uploadHandler(t *testing.T) (*Handler, *keptImages, context.Context, string) {
	t.Helper()
	store := newFakeStore()
	images := &keptImages{data: map[string][]byte{}}
	h := New(Options{Queries: store, Tx: store, Images: images, ImageBucket: "recipes"})
	ctx := withClaims(context.Background(), testUser, testFamily)
	recipe := seedRecipe(t, h, ctx, &recipesv1.CreateRecipeRequest{Title: "Borshch", Servings: 4})
	return h, images, ctx, recipe.Id
}

func TestUploadRecipeImageDropsLocationMetadata(t *testing.T) {
	h, images, ctx, recipeID := uploadHandler(t)

	if _, err := h.UploadRecipeImage(ctx, connect.NewRequest(&recipesv1.UploadRecipeImageRequest{
		RecipeId: recipeID, ContentType: "image/jpeg", ImageData: photoWithLocation(),
	})); err != nil {
		t.Fatalf("UploadRecipeImage: %v", err)
	}
	if len(images.data) != 1 {
		t.Fatalf("stored %d objects, want 1", len(images.data))
	}
	for key, stored := range images.data {
		if bytes.Contains(stored, photoLocation) {
			t.Fatalf("%s kept the photo's location in a publicly readable object", key)
		}
	}
}

func TestUploadRecipeImageRefusesBytesThatAreNotTheDeclaredImage(t *testing.T) {
	h, images, ctx, recipeID := uploadHandler(t)

	_, err := h.UploadRecipeImage(ctx, connect.NewRequest(&recipesv1.UploadRecipeImageRequest{
		RecipeId: recipeID, ContentType: "image/png", ImageData: []byte("<html><script>alert(1)</script></html>"),
	}))
	if code := connect.CodeOf(err); code != connect.CodeInvalidArgument {
		t.Fatalf("code = %v, want invalid_argument (err %v)", code, err)
	}
	if reason, _, _ := rpc.ReasonOf(err); reason != rpc.ReasonUnsupportedImageType {
		t.Errorf("reason = %q, want %q", reason, rpc.ReasonUnsupportedImageType)
	}
	if len(images.data) != 0 {
		t.Fatal("the bytes were stored anyway")
	}
}
