package handler

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"strconv"
	"time"

	"connectrpc.com/connect"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/nnc/family-manager/libs/go/rpc"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/service/caller"
	"github.com/nnc/family-manager/libs/go/service/membership"
	recipesv1 "github.com/nnc/family-manager/sdk/go/recipes/v1"
	"github.com/nnc/family-manager/services/recipes/db"
	"github.com/nnc/family-manager/services/recipes/internal/imagemeta"
)

type pgtypeUUID = pgtype.UUID

type ImageStore interface {
	Put(ctx context.Context, bucket, key string, r io.Reader, size int64, contentType string) (string, error)
}

type Handler struct {
	q           db.Querier
	tx          Tx
	images      ImageStore
	imageBucket string
	log         *slog.Logger
	now         func() time.Time
}

type Tx interface {
	InTx(ctx context.Context, fn func(q db.Querier) error) error
}

type Options struct {
	Queries     db.Querier
	Tx          Tx
	Images      ImageStore
	ImageBucket string
	Log         *slog.Logger
	Now         func() time.Time
}

func New(opts Options) *Handler {
	h := &Handler{
		q:           opts.Queries,
		tx:          opts.Tx,
		images:      opts.Images,
		imageBucket: opts.ImageBucket,
		log:         opts.Log,
		now:         opts.Now,
	}
	if h.log == nil {
		h.log = slog.Default()
	}
	if h.now == nil {
		h.now = time.Now
	}
	if h.tx == nil {
		h.tx = withoutTx{h.q}
	}
	if h.images == nil {
		h.images = noopImages{}
	}
	return h
}

type noopImages struct{}

func (noopImages) Put(context.Context, string, string, io.Reader, int64, string) (string, error) {
	return "", errors.New("image storage not configured")
}

func (h *Handler) familyOf(ctx context.Context) (string, error) {
	c, err := caller.FromClaims(ctx, h.refusals())
	if err != nil {
		return "", err
	}
	return c.FamilyID, nil
}

func (h *Handler) refusals() caller.Refusals {
	return caller.Refusals{
		NoFamily:   &caller.Refusal{Code: connect.CodeFailedPrecondition, Reason: rpc.ReasonNoFamily, Message: "caller belongs to no family"},
		BadFamily:  &caller.Refusal{Code: connect.CodeUnauthenticated, Message: "token family_id is not a uuid"},
		BadSubject: &caller.Refusal{Code: connect.CodeUnauthenticated, Message: "token subject is not a uuid"},
		Membership: &caller.Membership{
			Checker: membership.Lookup(h.memberRevision),
			Stale:   caller.Refusal{Code: connect.CodeFailedPrecondition, Reason: rpc.ReasonMembershipStale, Message: "this membership has ended; sign in again"},
			LookupFailed: func(ctx context.Context, err error) error {
				return h.internal(ctx, err, "get member revision")
			},
		},
	}
}

func (h *Handler) memberRevision(ctx context.Context, family, user pgtype.UUID) (membership.Revision, error) {
	row, err := h.q.GetMemberRevision(ctx, db.GetMemberRevisionParams{FamilyID: family, UserID: user})
	if err != nil {
		return membership.Revision{}, err
	}
	return membership.Revision{Revision: row.Revision, Removed: row.Removed}, nil
}

func (h *Handler) userOf(ctx context.Context) (string, error) {
	claims, err := fmauth.Require(ctx)
	if err != nil {
		return "", err
	}
	if claims.UserID == "" {
		return "", connect.NewError(connect.CodeUnauthenticated, errors.New("token has no subject"))
	}
	return claims.UserID, nil
}

func (h *Handler) CreateCategory(
	ctx context.Context, req *connect.Request[recipesv1.CreateCategoryRequest],
) (*connect.Response[recipesv1.CreateCategoryResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}
	name := trimmed(req.Msg.GetName())
	if name == "" {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonNameRequired, errors.New("name is required"), nil)
	}

	famUUID, err := pgconv.UUID(familyID)
	if err != nil {
		return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("bad family id: %w", err))
	}

	cat, err := h.q.CreateCategory(ctx, db.CreateCategoryParams{FamilyID: famUUID, Name: name})
	if err != nil {
		return nil, h.internal(ctx, err, "create category")
	}
	return connect.NewResponse(&recipesv1.CreateCategoryResponse{Category: toProtoCategory(cat)}), nil
}

func (h *Handler) ListCategories(
	ctx context.Context, _ *connect.Request[recipesv1.ListCategoriesRequest],
) (*connect.Response[recipesv1.ListCategoriesResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := h.q.ListCategories(ctx, pgconv.MustUUID(familyID))
	if err != nil {
		return nil, h.internal(ctx, err, "list categories")
	}
	out := make([]*recipesv1.Category, 0, len(rows))
	for _, c := range rows {
		out = append(out, toProtoCategory(c))
	}
	return connect.NewResponse(&recipesv1.ListCategoriesResponse{Categories: out}), nil
}

func (h *Handler) CreateSubcategory(
	ctx context.Context, req *connect.Request[recipesv1.CreateSubcategoryRequest],
) (*connect.Response[recipesv1.CreateSubcategoryResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}
	name := trimmed(req.Msg.GetName())
	if name == "" {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonNameRequired, errors.New("name is required"), nil)
	}
	catID, err := pgconv.UUID(req.Msg.GetCategoryId())
	if err != nil || !catID.Valid {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonCategoryRequired, errors.New("category_id is required"), nil)
	}
	famUUID, err := pgconv.UUID(familyID)
	if err != nil {
		return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("bad family id: %w", err))
	}

	if err := h.validateTaxonomy(ctx, h.q, familyID, catID, pgtype.UUID{}); err != nil {
		return nil, err
	}

	sub, err := h.q.CreateSubcategory(ctx, db.CreateSubcategoryParams{
		CategoryID: catID, FamilyID: famUUID, Name: name,
	})
	if err != nil {
		return nil, h.internal(ctx, err, "create subcategory")
	}
	return connect.NewResponse(&recipesv1.CreateSubcategoryResponse{Subcategory: toProtoSubcategory(sub)}), nil
}

func (h *Handler) ListSubcategories(
	ctx context.Context, req *connect.Request[recipesv1.ListSubcategoriesRequest],
) (*connect.Response[recipesv1.ListSubcategoriesResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}
	catID, err := pgconv.UUID(req.Msg.GetCategoryId())
	if err != nil || !catID.Valid {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonCategoryRequired, errors.New("category_id is required"), nil)
	}
	rows, err := h.q.ListSubcategories(ctx, db.ListSubcategoriesParams{CategoryID: catID, FamilyID: pgconv.MustUUID(familyID)})
	if err != nil {
		return nil, h.internal(ctx, err, "list subcategories")
	}
	out := make([]*recipesv1.Subcategory, 0, len(rows))
	for _, s := range rows {
		out = append(out, toProtoSubcategory(s))
	}
	return connect.NewResponse(&recipesv1.ListSubcategoriesResponse{Subcategories: out}), nil
}

func (h *Handler) CreateRecipe(
	ctx context.Context, req *connect.Request[recipesv1.CreateRecipeRequest],
) (*connect.Response[recipesv1.CreateRecipeResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}
	userID, err := h.userOf(ctx)
	if err != nil {
		return nil, err
	}
	title := trimmed(req.Msg.GetTitle())
	if title == "" {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonTitleRequired, errors.New("title is required"), nil)
	}
	if err := checkRecipeSize(title, req.Msg.GetDescription(), req.Msg.GetNotes(),
		len(req.Msg.GetIngredients()), len(req.Msg.GetSteps())); err != nil {
		return nil, err
	}
	if err := checkDurations(req.Msg.GetPrepSeconds(), req.Msg.GetCookSeconds(), req.Msg.GetSteps()); err != nil {
		return nil, err
	}
	servings := atLeastOneServing(req.Msg.GetServings())

	famUUID, err := pgconv.UUID(familyID)
	if err != nil {
		return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("bad family id: %w", err))
	}
	userUUID, err := pgconv.UUID(userID)
	if err != nil {
		return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("bad user id: %w", err))
	}
	catID, subID, err := taxonomyIDs(req.Msg.GetCategoryId(), req.Msg.GetSubcategoryId())
	if err != nil {
		return nil, err
	}

	var r db.Recipe
	if err := h.inTx(ctx, func(q db.Querier) error {
		if err := h.validateTaxonomy(ctx, q, familyID, catID, subID); err != nil {
			return err
		}
		var err error
		r, err = q.CreateRecipe(ctx, db.CreateRecipeParams{
			FamilyID:      famUUID,
			Title:         title,
			Description:   req.Msg.GetDescription(),
			CategoryID:    catID,
			SubcategoryID: subID,
			Servings:      servings,
			PrepSeconds:   req.Msg.GetPrepSeconds(),
			CookSeconds:   req.Msg.GetCookSeconds(),
			AuthorUserID:  userUUID,
			Notes:         req.Msg.GetNotes(),
			Rating:        clampRating(req.Msg.GetRating()),
			Kcal:          maxInt32(req.Msg.GetNutrition().GetKcal(), 0),
			ProteinG:      nonNegative(req.Msg.GetNutrition().GetProteinG()),
			FatG:          nonNegative(req.Msg.GetNutrition().GetFatG()),
			CarbsG:        nonNegative(req.Msg.GetNutrition().GetCarbsG()),
		})
		if err != nil {
			return h.internal(ctx, err, "create recipe")
		}
		if err := h.saveIngredientsAndSteps(ctx, q, r.ID, req.Msg.GetIngredients(), req.Msg.GetSteps()); err != nil {
			return err
		}
		return enqueueEvent(ctx, q, familyID, events.SubjectRecipesRecipeCreated, &recipesv1.RecipeCreatedEvent{
			FamilyId: familyID, RecipeId: pgconv.UUIDString(r.ID), AuthorUserId: userID, OccurredAt: h.timestamp(),
		})
	}); err != nil {
		return nil, err
	}

	ingredients, steps, err := h.loadIngredientsAndSteps(ctx, r.ID)
	if err != nil {
		return nil, err
	}

	return connect.NewResponse(&recipesv1.CreateRecipeResponse{
		Recipe: toProtoRecipe(r, ingredients, steps),
	}), nil
}

func (h *Handler) GetRecipe(
	ctx context.Context, req *connect.Request[recipesv1.GetRecipeRequest],
) (*connect.Response[recipesv1.GetRecipeResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}
	recipeID, err := pgconv.UUID(req.Msg.GetRecipeId())
	if err != nil || !recipeID.Valid {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("recipe_id is required"))
	}

	r, err := h.q.GetRecipe(ctx, recipeID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, rpc.NotFound("recipe")
		}
		return nil, h.internal(ctx, err, "get recipe")
	}
	if pgconv.UUIDString(r.FamilyID) != familyID {
		return nil, rpc.NotFound("recipe")
	}

	ingredients, steps, err := h.loadIngredientsAndSteps(ctx, r.ID)
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&recipesv1.GetRecipeResponse{
		Recipe: toProtoRecipe(r, ingredients, steps),
	}), nil
}

func (h *Handler) ListRecipes(
	ctx context.Context, req *connect.Request[recipesv1.ListRecipesRequest],
) (*connect.Response[recipesv1.ListRecipesResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}

	var userUUID pgtype.UUID
	if req.Msg.GetFavoriteOnly() {
		userID, err := h.userOf(ctx)
		if err != nil {
			return nil, err
		}
		userUUID = pgconv.MustUUID(userID)
	}

	order := sortKey(req.Msg.GetSort())
	pageSize := req.Msg.GetPageSize()
	if pageSize <= 0 {
		pageSize = defaultRecipePageSize
	}
	if pageSize > maxRecipePageSize {
		pageSize = maxRecipePageSize
	}
	var cursor recipeCursor
	if req.Msg.GetCursor() != "" {
		cursor, err = decodeRecipeCursor(req.Msg.GetCursor(), order)
		if err != nil {
			return nil, connect.NewError(connect.CodeInvalidArgument, err)
		}
	}
	cursorCreatedAt, cursorID := pgtype.Timestamptz{}, pgtype.UUID{}
	if cursor.Version != 0 {
		cursorCreatedAt, cursorID, err = recipeCursorParams(cursor)
		if err != nil {
			return nil, connect.NewError(connect.CodeInvalidArgument, err)
		}
	}

	arg := db.ListRecipesParams{
		FamilyID:        pgconv.MustUUID(familyID),
		CategoryID:      pgconv.MustUUID(req.Msg.GetCategoryId()),
		SubcategoryID:   pgconv.MustUUID(req.Msg.GetSubcategoryId()),
		Search:          optionalText(req.Msg.GetSearch()),
		Ingredient:      optionalText(req.Msg.GetIngredient()),
		MinRating:       clampInt32(req.Msg.GetMinRating(), 0, 5),
		MaxTotalSeconds: max0(req.Msg.GetMaxTotalSeconds()),
		FavoriteOnly:    req.Msg.GetFavoriteOnly(),
		UserID:          userUUID,
		CursorCreatedAt: cursorCreatedAt,
		Sort:            order,
		CursorTitle:     cursor.Title,
		CursorID:        cursorID,
		CursorSortValue: cursor.SortValue,
		PageSize:        pageSize + 1,
	}
	rows, err := h.q.ListRecipes(ctx, arg)
	if err != nil {
		return nil, h.internal(ctx, err, "list recipes")
	}
	response := &recipesv1.ListRecipesResponse{Recipes: make([]*recipesv1.Recipe, 0, len(rows))}
	hasNext := len(rows) > int(pageSize)
	if hasNext {
		rows = rows[:pageSize]
		response.NextCursor, err = encodeRecipeCursor(rows[len(rows)-1], order)
		if err != nil {
			return nil, h.internal(ctx, err, "encode recipe cursor")
		}
	}
	response.Recipes, err = h.loadRecipes(ctx, rows)
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(response), nil
}

func (h *Handler) RateRecipe(
	ctx context.Context, req *connect.Request[recipesv1.RateRecipeRequest],
) (*connect.Response[recipesv1.RateRecipeResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}
	recipeID, err := pgconv.UUID(req.Msg.GetRecipeId())
	if err != nil || !recipeID.Valid {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("recipe_id is required"))
	}
	rating := req.Msg.GetRating()
	if rating < 0 || rating > 5 {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonRatingOutOfRange, errors.New("rating must be 0..5"), nil)
	}

	r, err := h.q.GetRecipe(ctx, recipeID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, rpc.NotFound("recipe")
		}
		return nil, h.internal(ctx, err, "get recipe")
	}
	if pgconv.UUIDString(r.FamilyID) != familyID {
		return nil, rpc.NotFound("recipe")
	}

	if err := h.inTx(ctx, func(q db.Querier) error {
		var err error
		r, err = q.SetRecipeRating(ctx, db.SetRecipeRatingParams{ID: r.ID, Rating: int16(rating)})
		if err != nil {
			return h.internal(ctx, err, "set rating")
		}
		return enqueueEvent(ctx, q, familyID, events.SubjectRecipesRecipeUpdated, &recipesv1.RecipeUpdatedEvent{
			FamilyId: familyID, RecipeId: pgconv.UUIDString(r.ID), OccurredAt: h.timestamp(),
		})
	}); err != nil {
		return nil, err
	}
	ingredients, steps, err := h.loadIngredientsAndSteps(ctx, r.ID)
	if err != nil {
		return nil, err
	}

	return connect.NewResponse(&recipesv1.RateRecipeResponse{
		Recipe: toProtoRecipe(r, ingredients, steps),
	}), nil
}

func (h *Handler) UpdateRecipe(
	ctx context.Context, req *connect.Request[recipesv1.UpdateRecipeRequest],
) (*connect.Response[recipesv1.UpdateRecipeResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}
	recipeID, err := pgconv.UUID(req.Msg.GetRecipeId())
	if err != nil || !recipeID.Valid {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("recipe_id is required"))
	}
	title := trimmed(req.Msg.GetTitle())
	if title == "" {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonTitleRequired, errors.New("title is required"), nil)
	}
	if err := checkRecipeSize(title, req.Msg.GetDescription(), req.Msg.GetNotes(),
		len(req.Msg.GetIngredients()), len(req.Msg.GetSteps())); err != nil {
		return nil, err
	}
	if err := checkDurations(req.Msg.GetPrepSeconds(), req.Msg.GetCookSeconds(), req.Msg.GetSteps()); err != nil {
		return nil, err
	}

	r, err := h.q.GetRecipe(ctx, recipeID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, rpc.NotFound("recipe")
		}
		return nil, h.internal(ctx, err, "get recipe")
	}
	if pgconv.UUIDString(r.FamilyID) != familyID {
		return nil, rpc.NotFound("recipe")
	}

	catID, subID, err := taxonomyIDs(req.Msg.GetCategoryId(), req.Msg.GetSubcategoryId())
	if err != nil {
		return nil, err
	}

	n := nutritionUpdate(req.Msg.GetNutrition())

	if err := h.inTx(ctx, func(q db.Querier) error {
		if err := h.validateTaxonomy(ctx, q, familyID, catID, subID); err != nil {
			return err
		}
		var err error
		r, err = q.UpdateRecipe(ctx, db.UpdateRecipeParams{
			ID:            r.ID,
			Title:         title,
			Description:   req.Msg.GetDescription(),
			CategoryID:    catID,
			SubcategoryID: subID,
			Servings:      atLeastOneServing(req.Msg.GetServings()),
			PrepSeconds:   req.Msg.GetPrepSeconds(),
			CookSeconds:   req.Msg.GetCookSeconds(),
			Notes:         req.Msg.GetNotes(),
			Rating:        clampRating(req.Msg.GetRating()),
			Kcal:          n.kcal,
			ProteinG:      n.proteinG,
			FatG:          n.fatG,
			CarbsG:        n.carbsG,
		})
		if err != nil {
			return h.internal(ctx, err, "update recipe")
		}
		if err := q.DeleteIngredients(ctx, r.ID); err != nil {
			return h.internal(ctx, err, "clear ingredients")
		}
		if err := q.DeleteSteps(ctx, r.ID); err != nil {
			return h.internal(ctx, err, "clear steps")
		}
		if err := h.saveIngredientsAndSteps(ctx, q, r.ID, req.Msg.GetIngredients(), req.Msg.GetSteps()); err != nil {
			return err
		}
		return enqueueEvent(ctx, q, familyID, events.SubjectRecipesRecipeUpdated, &recipesv1.RecipeUpdatedEvent{
			FamilyId: familyID, RecipeId: pgconv.UUIDString(r.ID), OccurredAt: h.timestamp(),
		})
	}); err != nil {
		return nil, err
	}

	ingredients, steps, err := h.loadIngredientsAndSteps(ctx, r.ID)
	if err != nil {
		return nil, err
	}

	return connect.NewResponse(&recipesv1.UpdateRecipeResponse{
		Recipe: toProtoRecipe(r, ingredients, steps),
	}), nil
}

func (h *Handler) DeleteRecipe(
	ctx context.Context, req *connect.Request[recipesv1.DeleteRecipeRequest],
) (*connect.Response[recipesv1.DeleteRecipeResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}
	recipeID, err := pgconv.UUID(req.Msg.GetRecipeId())
	if err != nil || !recipeID.Valid {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("recipe_id is required"))
	}

	r, err := h.q.GetRecipe(ctx, recipeID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, rpc.NotFound("recipe")
		}
		return nil, h.internal(ctx, err, "get recipe")
	}
	if pgconv.UUIDString(r.FamilyID) != familyID {
		return nil, rpc.NotFound("recipe")
	}

	if err := h.inTx(ctx, func(q db.Querier) error {
		rows, err := q.DeleteRecipe(ctx, recipeID)
		if err != nil {
			return h.internal(ctx, err, "delete recipe")
		}
		if rows == 0 {
			return rpc.NotFound("recipe")
		}
		return enqueueEvent(ctx, q, familyID, events.SubjectRecipesRecipeDeleted, &recipesv1.RecipeDeletedEvent{
			FamilyId: familyID, RecipeId: pgconv.UUIDString(r.ID), OccurredAt: h.timestamp(),
		})
	}); err != nil {
		return nil, err
	}

	return connect.NewResponse(&recipesv1.DeleteRecipeResponse{}), nil
}

const maxImageBytes = 8 << 20

func (h *Handler) UploadRecipeImage(
	ctx context.Context, req *connect.Request[recipesv1.UploadRecipeImageRequest],
) (*connect.Response[recipesv1.UploadRecipeImageResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}
	recipeID, err := pgconv.UUID(req.Msg.GetRecipeId())
	if err != nil || !recipeID.Valid {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("recipe_id is required"))
	}
	contentType := req.Msg.GetContentType()
	ext, ok := imageExtensions[contentType]
	if !ok {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonUnsupportedImageType,
			fmt.Errorf("unsupported content_type %q", contentType), nil)
	}
	data := req.Msg.GetImageData()
	if len(data) == 0 {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonImageRequired, errors.New("image_data is required"), nil)
	}
	if len(data) > maxImageBytes {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonImageTooLarge, errors.New("image exceeds 8MB limit"), nil)
	}
	data, err = imagemeta.Strip(contentType, data)
	if err != nil {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonUnsupportedImageType,
			fmt.Errorf("image_data is not a readable %s image", contentType), nil)
	}

	r, err := h.q.GetRecipe(ctx, recipeID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, rpc.NotFound("recipe")
		}
		return nil, h.internal(ctx, err, "get recipe")
	}
	if pgconv.UUIDString(r.FamilyID) != familyID {
		return nil, rpc.NotFound("recipe")
	}

	key := fmt.Sprintf("%s/%s%s", familyID, pgconv.UUIDString(recipeID), ext)
	url, err := h.images.Put(ctx, h.imageBucket, key, bytes.NewReader(data), int64(len(data)), contentType)
	if err != nil {
		h.log.ErrorContext(ctx, "upload image", slog.String("error", err.Error()))
		return nil, rpc.NewError(connect.CodeUnavailable, rpc.ReasonImageStorageUnavailable,
			errors.New("image storage is unavailable"), nil)
	}

	if err := h.inTx(ctx, func(q db.Querier) error {
		var err error
		r, err = q.UpdateRecipeImage(ctx, db.UpdateRecipeImageParams{ID: recipeID, ImageUrl: url})
		if err != nil {
			return h.internal(ctx, err, "save image url")
		}
		return enqueueEvent(ctx, q, familyID, events.SubjectRecipesRecipeUpdated, &recipesv1.RecipeUpdatedEvent{
			FamilyId: familyID, RecipeId: pgconv.UUIDString(r.ID), OccurredAt: h.timestamp(),
		})
	}); err != nil {
		return nil, err
	}

	ingredients, steps, err := h.loadIngredientsAndSteps(ctx, r.ID)
	if err != nil {
		return nil, err
	}

	return connect.NewResponse(&recipesv1.UploadRecipeImageResponse{
		Recipe: toProtoRecipe(r, ingredients, steps),
	}), nil
}

var imageExtensions = map[string]string{
	"image/jpeg": ".jpg",
	"image/png":  ".png",
	"image/webp": ".webp",
}

func (h *Handler) ToggleFavorite(
	ctx context.Context, req *connect.Request[recipesv1.ToggleFavoriteRequest],
) (*connect.Response[recipesv1.ToggleFavoriteResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}
	userID, err := h.userOf(ctx)
	if err != nil {
		return nil, err
	}
	recipeID, err := pgconv.UUID(req.Msg.GetRecipeId())
	if err != nil || !recipeID.Valid {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("recipe_id is required"))
	}

	userUUID := pgconv.MustUUID(userID)
	var isFavorite bool
	if err := h.inTx(ctx, func(q db.Querier) error {
		r, err := q.GetRecipeForUpdate(ctx, recipeID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return rpc.NotFound("recipe")
			}
			return h.internal(ctx, err, "lock recipe")
		}
		if pgconv.UUIDString(r.FamilyID) != familyID {
			return rpc.NotFound("recipe")
		}
		isFav, err := q.IsFavorite(ctx, db.IsFavoriteParams{RecipeID: recipeID, UserID: userUUID})
		if err != nil {
			return h.internal(ctx, err, "check favorite")
		}
		if isFav {
			if err := q.RemoveFavorite(ctx, db.RemoveFavoriteParams{RecipeID: recipeID, UserID: userUUID}); err != nil {
				return h.internal(ctx, err, "remove favorite")
			}
			if err := q.DecrementFavoriteCount(ctx, recipeID); err != nil {
				return h.internal(ctx, err, "decrement count")
			}
		} else {
			if err := q.AddFavorite(ctx, db.AddFavoriteParams{RecipeID: recipeID, UserID: userUUID}); err != nil {
				return h.internal(ctx, err, "add favorite")
			}
			if err := q.IncrementFavoriteCount(ctx, recipeID); err != nil {
				return h.internal(ctx, err, "increment count")
			}
		}
		isFavorite = !isFav
		return nil
	}); err != nil {
		return nil, err
	}
	return connect.NewResponse(&recipesv1.ToggleFavoriteResponse{IsFavorite: isFavorite}), nil
}

func (h *Handler) ListFavorites(
	ctx context.Context, _ *connect.Request[recipesv1.ListFavoritesRequest],
) (*connect.Response[recipesv1.ListFavoritesResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}
	userID, err := h.userOf(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := h.q.ListFavoriteRecipes(ctx, db.ListFavoriteRecipesParams{UserID: pgconv.MustUUID(userID), FamilyID: pgconv.MustUUID(familyID)})
	if err != nil {
		return nil, h.internal(ctx, err, "list favorites")
	}
	out, err := h.loadRecipes(ctx, rows)
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&recipesv1.ListFavoritesResponse{Recipes: out}), nil
}

func (h *Handler) AddComment(
	ctx context.Context, req *connect.Request[recipesv1.AddCommentRequest],
) (*connect.Response[recipesv1.AddCommentResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}
	userID, err := h.userOf(ctx)
	if err != nil {
		return nil, err
	}
	recipeID, err := pgconv.UUID(req.Msg.GetRecipeId())
	if err != nil || !recipeID.Valid {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("recipe_id is required"))
	}
	body := trimmed(req.Msg.GetBody())
	if body == "" {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonCommentRequired, errors.New("body is required"), nil)
	}
	if len([]rune(body)) > maxCommentRunes {
		return nil, rpc.TooLong("comment", maxCommentRunes,
			fmt.Errorf("a comment may be at most %d characters", maxCommentRunes))
	}

	r, err := h.q.GetRecipe(ctx, recipeID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, rpc.NotFound("recipe")
		}
		return nil, h.internal(ctx, err, "get recipe")
	}
	if pgconv.UUIDString(r.FamilyID) != familyID {
		return nil, rpc.NotFound("recipe")
	}

	userUUID := pgconv.MustUUID(userID)

	var c db.RecipeComment
	if err := h.inTx(ctx, func(q db.Querier) error {
		var err error
		c, err = q.AddComment(ctx, db.AddCommentParams{
			RecipeID: recipeID, UserID: userUUID, Body: body,
		})
		if err != nil {
			return h.internal(ctx, err, "add comment")
		}
		if err := q.IncrementCommentCount(ctx, recipeID); err != nil {
			return h.internal(ctx, err, "increment comment count")
		}
		return nil
	}); err != nil {
		return nil, err
	}
	return connect.NewResponse(&recipesv1.AddCommentResponse{Comment: toProtoComment(c)}), nil
}

func (h *Handler) ListComments(
	ctx context.Context, req *connect.Request[recipesv1.ListCommentsRequest],
) (*connect.Response[recipesv1.ListCommentsResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}
	recipeID, err := pgconv.UUID(req.Msg.GetRecipeId())
	if err != nil || !recipeID.Valid {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("recipe_id is required"))
	}

	r, err := h.q.GetRecipe(ctx, recipeID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, rpc.NotFound("recipe")
		}
		return nil, h.internal(ctx, err, "get recipe")
	}
	if pgconv.UUIDString(r.FamilyID) != familyID {
		return nil, rpc.NotFound("recipe")
	}

	rows, err := h.q.ListComments(ctx, recipeID)
	if err != nil {
		return nil, h.internal(ctx, err, "list comments")
	}
	out := make([]*recipesv1.Comment, 0, len(rows))
	for _, c := range rows {
		out = append(out, toProtoComment(c))
	}
	return connect.NewResponse(&recipesv1.ListCommentsResponse{Comments: out}), nil
}

func (h *Handler) PlanMeal(
	ctx context.Context, req *connect.Request[recipesv1.PlanMealRequest],
) (*connect.Response[recipesv1.PlanMealResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}
	recipeID, err := pgconv.UUID(req.Msg.GetRecipeId())
	if err != nil || !recipeID.Valid {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("recipe_id is required"))
	}
	date, err := pgconv.Date(req.Msg.GetDate())
	if err != nil || !date.Valid {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonInvalidDate, errors.New("date is required (YYYY-MM-DD)"),
			map[string]string{rpc.ParamField: "date"})
	}

	r, err := h.q.GetRecipe(ctx, recipeID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, rpc.NotFound("recipe")
		}
		return nil, h.internal(ctx, err, "get recipe")
	}
	if pgconv.UUIDString(r.FamilyID) != familyID {
		return nil, rpc.NotFound("recipe")
	}

	famUUID := pgconv.MustUUID(familyID)
	var entry db.MealPlanEntry
	if err := h.inTx(ctx, func(q db.Querier) error {
		var err error
		entry, err = q.PlanMeal(ctx, db.PlanMealParams{
			FamilyID: famUUID, RecipeID: recipeID, PlanDate: date,
			Slot: slotFromProto(req.Msg.GetSlot()), Servings: atLeastOneServing(req.Msg.GetServings()),
		})
		if err != nil {
			return h.internal(ctx, err, "plan meal")
		}
		return enqueueEvent(ctx, q, familyID, events.SubjectRecipesMealPlanned, &recipesv1.MealPlannedEvent{
			FamilyId: familyID, EntryId: pgconv.UUIDString(entry.ID), RecipeId: pgconv.UUIDString(recipeID),
			Date: req.Msg.GetDate(), Slot: req.Msg.GetSlot(), OccurredAt: h.timestamp(),
		})
	}); err != nil {
		return nil, err
	}

	return connect.NewResponse(&recipesv1.PlanMealResponse{Entry: toProtoMealPlanEntry(entry)}), nil
}

func (h *Handler) ListMealPlan(
	ctx context.Context, req *connect.Request[recipesv1.ListMealPlanRequest],
) (*connect.Response[recipesv1.ListMealPlanResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}

	fromDate, err := pgconv.Date(req.Msg.GetFromDate())
	if err != nil {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonInvalidDate, errors.New("from_date is invalid"),
			map[string]string{rpc.ParamField: "from_date"})
	}
	if !fromDate.Valid {
		fromDate = pgconv.DateFromToday()
	}
	toDate, err := pgconv.Date(req.Msg.GetToDate())
	if err != nil || !toDate.Valid {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonInvalidDate, errors.New("to_date is required (YYYY-MM-DD)"),
			map[string]string{rpc.ParamField: "to_date"})
	}

	rows, err := h.q.ListMealPlan(ctx, db.ListMealPlanParams{
		FamilyID:   pgconv.MustUUID(familyID),
		PlanDate:   fromDate,
		PlanDate_2: toDate,
	})
	if err != nil {
		return nil, h.internal(ctx, err, "list meal plan")
	}
	out := make([]*recipesv1.MealPlanEntry, 0, len(rows))
	for _, e := range rows {
		out = append(out, toProtoMealPlanEntry(e))
	}
	return connect.NewResponse(&recipesv1.ListMealPlanResponse{Entries: out}), nil
}

func (h *Handler) RemoveMealPlanEntry(
	ctx context.Context, req *connect.Request[recipesv1.RemoveMealPlanEntryRequest],
) (*connect.Response[recipesv1.RemoveMealPlanEntryResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}
	entryID, err := pgconv.UUID(req.Msg.GetEntryId())
	if err != nil || !entryID.Valid {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("entry_id is required"))
	}

	rows, err := h.q.RemoveMealPlanEntry(ctx, db.RemoveMealPlanEntryParams{
		ID: entryID, FamilyID: pgconv.MustUUID(familyID),
	})
	if err != nil {
		return nil, h.internal(ctx, err, "remove meal plan entry")
	}
	if rows == 0 {
		return nil, rpc.NotFound("entry")
	}
	return connect.NewResponse(&recipesv1.RemoveMealPlanEntryResponse{}), nil
}

func (h *Handler) TotalIngredients(
	ctx context.Context, req *connect.Request[recipesv1.TotalIngredientsRequest],
) (*connect.Response[recipesv1.TotalIngredientsResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}

	fromDate, err := pgconv.Date(req.Msg.GetFromDate())
	if err != nil {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonInvalidDate, errors.New("from_date is invalid"),
			map[string]string{rpc.ParamField: "from_date"})
	}
	if !fromDate.Valid {
		fromDate = pgconv.DateFromToday()
	}
	toDate, err := pgconv.Date(req.Msg.GetToDate())
	if err != nil || !toDate.Valid {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonInvalidDate, errors.New("to_date is required (YYYY-MM-DD)"),
			map[string]string{rpc.ParamField: "to_date"})
	}

	rows, err := h.q.TotalIngredients(ctx, db.TotalIngredientsParams{
		FamilyID:   pgconv.MustUUID(familyID),
		PlanDate:   fromDate,
		PlanDate_2: toDate,
	})
	if err != nil {
		return nil, h.internal(ctx, err, "total ingredients")
	}
	out := make([]*recipesv1.IngredientTotal, 0, len(rows))
	for _, t := range rows {
		out = append(out, toProtoIngredientTotal(t))
	}
	return connect.NewResponse(&recipesv1.TotalIngredientsResponse{Totals: out}), nil
}

const maxBasketItems = 200

func (h *Handler) SumIngredients(
	ctx context.Context, req *connect.Request[recipesv1.SumIngredientsRequest],
) (*connect.Response[recipesv1.SumIngredientsResponse], error) {
	familyID, err := h.familyOf(ctx)
	if err != nil {
		return nil, err
	}
	items := req.Msg.GetItems()
	if len(items) == 0 {
		return connect.NewResponse(&recipesv1.SumIngredientsResponse{}), nil
	}
	if len(items) > maxBasketItems {
		return nil, rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonTooManyBasketItems,
			fmt.Errorf("at most %d basket items", maxBasketItems), map[string]string{rpc.ParamMax: strconv.Itoa(maxBasketItems)})
	}

	ids := make([]pgtype.UUID, 0, len(items))
	servings := make([]int32, 0, len(items))
	for _, it := range items {
		id, err := pgconv.UUID(it.GetRecipeId())
		if err != nil || !id.Valid {
			return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("recipe_id is invalid"))
		}
		ids = append(ids, id)
		servings = append(servings, max0(it.GetServings()))
	}

	rows, err := h.q.SumIngredientsForBasket(ctx, db.SumIngredientsForBasketParams{
		RecipeIds:    ids,
		ServingsList: servings,
		FamilyID:     pgconv.MustUUID(familyID),
	})
	if err != nil {
		return nil, h.internal(ctx, err, "sum ingredients")
	}
	out := make([]*recipesv1.IngredientTotal, 0, len(rows))
	for _, t := range rows {
		out = append(out, toProtoBasketTotal(t))
	}
	return connect.NewResponse(&recipesv1.SumIngredientsResponse{Totals: out}), nil
}

const (
	maxTitleRunes       = 200
	maxDescriptionRunes = 4000
	maxNotesRunes       = 4000
	maxIngredients      = 200
	maxSteps            = 200
	maxCommentRunes     = 2000
	maxDurationSeconds  = 365 * 24 * 60 * 60
)

func checkDurations(prep, cook int32, steps []*recipesv1.Step) error {
	check := func(field string, seconds int32) error {
		if seconds < 0 || seconds > maxDurationSeconds {
			return connect.NewError(connect.CodeInvalidArgument,
				fmt.Errorf("%s must be between 0 and %d seconds", field, maxDurationSeconds))
		}
		return nil
	}
	if err := check("prep_seconds", prep); err != nil {
		return err
	}
	if err := check("cook_seconds", cook); err != nil {
		return err
	}
	for _, step := range steps {
		if err := check("step duration_seconds", step.GetDurationSeconds()); err != nil {
			return err
		}
	}
	return nil
}

func checkRecipeSize(title, description, notes string, ingredients, steps int) error {
	tooLong := func(field string, value string, limit int) error {
		if len([]rune(value)) <= limit {
			return nil
		}
		return rpc.TooLong(field, limit,
			fmt.Errorf("%s must be at most %d characters", field, limit))
	}
	if err := tooLong("title", title, maxTitleRunes); err != nil {
		return err
	}
	if err := tooLong("description", description, maxDescriptionRunes); err != nil {
		return err
	}
	if err := tooLong("notes", notes, maxNotesRunes); err != nil {
		return err
	}
	if ingredients > maxIngredients {
		return rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonTooManyIngredients,
			fmt.Errorf("a recipe may have at most %d ingredients", maxIngredients), map[string]string{rpc.ParamMax: strconv.Itoa(maxIngredients)})
	}
	if steps > maxSteps {
		return rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonTooManySteps,
			fmt.Errorf("a recipe may have at most %d steps", maxSteps), map[string]string{rpc.ParamMax: strconv.Itoa(maxSteps)})
	}
	return nil
}

func atLeastOneServing(n int32) int32 {
	if n <= 0 {
		return 1
	}
	return n
}

func taxonomyIDs(categoryID, subcategoryID string) (cat, sub pgtypeUUID, err error) {
	cat, err = pgconv.UUID(categoryID)
	if err != nil {
		return cat, sub, connect.NewError(connect.CodeInvalidArgument,
			fmt.Errorf("category_id is not a uuid: %w", err))
	}
	sub, err = pgconv.UUID(subcategoryID)
	if err != nil {
		return cat, sub, connect.NewError(connect.CodeInvalidArgument,
			fmt.Errorf("subcategory_id is not a uuid: %w", err))
	}
	return cat, sub, nil
}

type withoutTx struct{ q db.Querier }

func (w withoutTx) InTx(_ context.Context, fn func(db.Querier) error) error { return fn(w.q) }

func (h *Handler) saveIngredientsAndSteps(
	ctx context.Context, q db.Querier, recipeID pgtypeUUID,
	ingredients []*recipesv1.Ingredient, steps []*recipesv1.Step,
) error {
	for i, ing := range ingredients {
		name := trimmed(ing.GetName())
		if name == "" {
			continue
		}
		if err := q.AddIngredient(ctx, db.AddIngredientParams{
			RecipeID: recipeID,
			Position: int32(i + 1),
			Name:     name,
			Amount:   ing.GetAmount(),
			Unit:     ing.GetUnit(),
		}); err != nil {
			return h.internal(ctx, err, "add ingredient")
		}
	}
	for i, step := range steps {
		instr := trimmed(step.GetInstruction())
		if instr == "" {
			continue
		}
		if err := q.AddStep(ctx, db.AddStepParams{
			RecipeID:        recipeID,
			Position:        int32(i + 1),
			Instruction:     instr,
			DurationSeconds: step.GetDurationSeconds(),
		}); err != nil {
			return h.internal(ctx, err, "add step")
		}
	}
	return nil
}

func (h *Handler) loadIngredientsAndSteps(
	ctx context.Context, recipeID pgtypeUUID,
) ([]db.RecipeIngredient, []db.RecipeStep, error) {
	ingredients, err := h.q.ListIngredients(ctx, recipeID)
	if err != nil {
		return nil, nil, h.internal(ctx, err, "list ingredients")
	}
	steps, err := h.q.ListSteps(ctx, recipeID)
	if err != nil {
		return nil, nil, h.internal(ctx, err, "list steps")
	}
	return ingredients, steps, nil
}

func (h *Handler) internal(ctx context.Context, err error, what string) error {
	return rpc.Internal(ctx, h.log, err, what)
}

func (h *Handler) loadRecipes(ctx context.Context, rows []db.Recipe) ([]*recipesv1.Recipe, error) {
	if len(rows) == 0 {
		return []*recipesv1.Recipe{}, nil
	}
	ids := make([]pgtype.UUID, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, r.ID)
	}
	ingredients, err := h.q.ListIngredientsByRecipeIDs(ctx, ids)
	if err != nil {
		return nil, h.internal(ctx, err, "list recipe ingredients")
	}
	steps, err := h.q.ListStepsByRecipeIDs(ctx, ids)
	if err != nil {
		return nil, h.internal(ctx, err, "list recipe steps")
	}
	ingredientsByRecipe := make(map[string][]db.RecipeIngredient, len(rows))
	for _, ingredient := range ingredients {
		id := pgconv.UUIDString(ingredient.RecipeID)
		ingredientsByRecipe[id] = append(ingredientsByRecipe[id], ingredient)
	}
	stepsByRecipe := make(map[string][]db.RecipeStep, len(rows))
	for _, step := range steps {
		id := pgconv.UUIDString(step.RecipeID)
		stepsByRecipe[id] = append(stepsByRecipe[id], step)
	}
	out := make([]*recipesv1.Recipe, 0, len(rows))
	for _, r := range rows {
		id := pgconv.UUIDString(r.ID)
		out = append(out, toProtoRecipe(r, ingredientsByRecipe[id], stepsByRecipe[id]))
	}
	return out, nil
}

func (h *Handler) validateTaxonomy(ctx context.Context, q db.Querier, familyID string, categoryID, subcategoryID pgtype.UUID) error {
	if categoryID.Valid {
		category, err := q.GetCategory(ctx, categoryID)
		if errors.Is(err, pgx.ErrNoRows) {
			return rpc.NotFound("category")
		}
		if err != nil {
			return h.internal(ctx, err, "get category")
		}
		if pgconv.UUIDString(category.FamilyID) != familyID {
			return rpc.NotFound("category")
		}
	}
	if subcategoryID.Valid {
		subcategory, err := q.GetSubcategory(ctx, subcategoryID)
		if errors.Is(err, pgx.ErrNoRows) {
			return rpc.NotFound("subcategory")
		}
		if err != nil {
			return h.internal(ctx, err, "get subcategory")
		}
		if pgconv.UUIDString(subcategory.FamilyID) != familyID {
			return rpc.NotFound("subcategory")
		}
		if !categoryID.Valid || subcategory.CategoryID != categoryID {
			return rpc.NewError(connect.CodeInvalidArgument, rpc.ReasonSubcategoryMismatch, errors.New("subcategory must belong to the selected category"), nil)
		}
	}
	return nil
}

func (h *Handler) inTx(ctx context.Context, fn func(db.Querier) error) error {
	err := h.tx.InTx(ctx, fn)
	if err == nil {
		return nil
	}
	var rpcErr *connect.Error
	if errors.As(err, &rpcErr) {
		return err
	}
	return h.internal(ctx, err, "recipe transaction")
}
