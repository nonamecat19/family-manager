package handler

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/services/recipes/db"
)

type fakeStore struct {
	txMu                      sync.Mutex
	inTx                      bool
	recipeLocked              bool
	categories                map[string]db.RecipeCategory
	subcategories             map[string]db.RecipeSubcategory
	recipes                   map[string]db.Recipe
	ingredients               map[string][]db.RecipeIngredient
	steps                     map[string][]db.RecipeStep
	favorites                 map[string]bool
	comments                  map[string]db.RecipeComment
	mealPlan                  map[string]db.MealPlanEntry
	outboxSubjects            []events.Subject
	listRecipesCalls          int
	listIngredientsBatchCalls int
	listStepsBatchCalls       int
	memberRevisions           map[string]db.GetMemberRevisionRow

	failOn map[string]error
}

func newFakeStore() *fakeStore {
	return &fakeStore{
		categories:    map[string]db.RecipeCategory{},
		subcategories: map[string]db.RecipeSubcategory{},
		recipes:       map[string]db.Recipe{},
		ingredients:   map[string][]db.RecipeIngredient{},
		steps:         map[string][]db.RecipeStep{},
		favorites:     map[string]bool{},
		comments:      map[string]db.RecipeComment{},
		mealPlan:      map[string]db.MealPlanEntry{},
		failOn:        map[string]error{},

		memberRevisions: map[string]db.GetMemberRevisionRow{},
	}
}

func favKey(recipeID, userID pgtype.UUID) string {
	return pgconv.UUIDString(recipeID) + "|" + pgconv.UUIDString(userID)
}

func (s *fakeStore) fail(op string) error { return s.failOn[op] }

func (s *fakeStore) CreateCategory(_ context.Context, arg db.CreateCategoryParams) (db.RecipeCategory, error) {
	if err := s.fail("CreateCategory"); err != nil {
		return db.RecipeCategory{}, err
	}
	c := db.RecipeCategory{
		ID:        pgconv.MustUUID(newUUID()),
		FamilyID:  arg.FamilyID,
		Name:      arg.Name,
		CreatedAt: pgtype.Timestamptz{Valid: true},
	}
	s.categories[pgconv.UUIDString(c.ID)] = c
	return c, nil
}

func (s *fakeStore) ListCategories(_ context.Context, familyID pgtype.UUID) ([]db.RecipeCategory, error) {
	var out []db.RecipeCategory
	for _, c := range s.categories {
		if pgconv.UUIDString(c.FamilyID) == pgconv.UUIDString(familyID) {
			out = append(out, c)
		}
	}
	return out, nil
}

func (s *fakeStore) CreateSubcategory(_ context.Context, arg db.CreateSubcategoryParams) (db.RecipeSubcategory, error) {
	sub := db.RecipeSubcategory{
		ID:         pgconv.MustUUID(newUUID()),
		CategoryID: arg.CategoryID,
		FamilyID:   arg.FamilyID,
		Name:       arg.Name,
		CreatedAt:  pgtype.Timestamptz{Valid: true},
	}
	s.subcategories[pgconv.UUIDString(sub.ID)] = sub
	return sub, nil
}

func (s *fakeStore) ListSubcategories(_ context.Context, arg db.ListSubcategoriesParams) ([]db.RecipeSubcategory, error) {
	var out []db.RecipeSubcategory
	for _, sub := range s.subcategories {
		if sub.CategoryID == arg.CategoryID && sub.FamilyID == arg.FamilyID {
			out = append(out, sub)
		}
	}
	return out, nil
}

func (s *fakeStore) GetSubcategory(_ context.Context, id pgtype.UUID) (db.RecipeSubcategory, error) {
	sub, ok := s.subcategories[pgconv.UUIDString(id)]
	if !ok {
		return db.RecipeSubcategory{}, pgx.ErrNoRows
	}
	return sub, nil
}

func (s *fakeStore) CreateRecipe(_ context.Context, arg db.CreateRecipeParams) (db.Recipe, error) {
	if err := s.fail("CreateRecipe"); err != nil {
		return db.Recipe{}, err
	}
	r := db.Recipe{
		ID:            pgconv.MustUUID(newUUID()),
		FamilyID:      arg.FamilyID,
		Title:         arg.Title,
		Description:   arg.Description,
		CategoryID:    arg.CategoryID,
		SubcategoryID: arg.SubcategoryID,
		Servings:      arg.Servings,
		PrepSeconds:   arg.PrepSeconds,
		CookSeconds:   arg.CookSeconds,
		AuthorUserID:  arg.AuthorUserID,
		Notes:         arg.Notes,
		Rating:        arg.Rating,
		Kcal:          arg.Kcal,
		ProteinG:      arg.ProteinG,
		FatG:          arg.FatG,
		CarbsG:        arg.CarbsG,
		CreatedAt:     pgtype.Timestamptz{Valid: true},
		UpdatedAt:     pgtype.Timestamptz{Valid: true},
	}
	s.recipes[pgconv.UUIDString(r.ID)] = r
	return r, nil
}

func (s *fakeStore) GetRecipe(_ context.Context, id pgtype.UUID) (db.Recipe, error) {
	r, ok := s.recipes[pgconv.UUIDString(id)]
	if !ok {
		return db.Recipe{}, pgx.ErrNoRows
	}
	return r, nil
}

func (s *fakeStore) ListRecipes(_ context.Context, arg db.ListRecipesParams) ([]db.Recipe, error) {
	s.listRecipesCalls++
	var out []db.Recipe
	for _, r := range s.recipes {
		if pgconv.UUIDString(r.FamilyID) != pgconv.UUIDString(arg.FamilyID) {
			continue
		}
		if arg.CategoryID.Valid && pgconv.UUIDString(r.CategoryID) != pgconv.UUIDString(arg.CategoryID) {
			continue
		}
		if arg.SubcategoryID.Valid && pgconv.UUIDString(r.SubcategoryID) != pgconv.UUIDString(arg.SubcategoryID) {
			continue
		}
		if arg.Search != nil && !strings.Contains(
			strings.ToLower(strings.TrimSpace(r.Title)), strings.ToLower(*arg.Search)) {
			continue
		}
		if arg.Ingredient != nil && !s.hasIngredientLike(r.ID, *arg.Ingredient) {
			continue
		}
		if int32(r.Rating) < arg.MinRating {
			continue
		}
		if arg.MaxTotalSeconds > 0 && r.PrepSeconds+r.CookSeconds > arg.MaxTotalSeconds {
			continue
		}
		if arg.FavoriteOnly && !s.favorites[pgconv.UUIDString(r.ID)+"|"+pgconv.UUIDString(arg.UserID)] {
			continue
		}
		if arg.CursorCreatedAt.Valid && !afterRecipeCursor(r, arg) {
			continue
		}
		out = append(out, r)
	}
	sortRecipes(out, arg.Sort)
	if len(out) > int(arg.PageSize) {
		out = out[:arg.PageSize]
	}
	return out, nil
}

func afterRecipeCursor(recipe db.Recipe, arg db.ListRecipesParams) bool {
	cursorTime := arg.CursorCreatedAt.Time
	createdAt := recipe.CreatedAt.Time
	compareCreated := func() bool {
		if !createdAt.Equal(cursorTime) {
			return createdAt.Before(cursorTime)
		}
		return pgconv.UUIDString(recipe.ID) < pgconv.UUIDString(arg.CursorID)
	}
	switch arg.Sort {
	case "title":
		title := strings.ToLower(strings.Trim(recipe.Title, " "))
		cursorTitle := strings.ToLower(strings.Trim(arg.CursorTitle, " "))
		if title != cursorTitle {
			return title > cursorTitle
		}
		return compareCreated()
	case "rating":
		if int32(recipe.Rating) != arg.CursorSortValue {
			return int32(recipe.Rating) < arg.CursorSortValue
		}
		return compareCreated()
	case "time":
		total := recipe.PrepSeconds + recipe.CookSeconds
		if total != arg.CursorSortValue {
			return total > arg.CursorSortValue
		}
		return compareCreated()
	case "favorites":
		if recipe.FavoriteCount != arg.CursorSortValue {
			return recipe.FavoriteCount < arg.CursorSortValue
		}
		return compareCreated()
	default:
		return compareCreated()
	}
}

func (s *fakeStore) hasIngredientLike(recipeID pgtype.UUID, needle string) bool {
	for _, ri := range s.ingredients[pgconv.UUIDString(recipeID)] {
		if strings.Contains(strings.ToLower(strings.TrimSpace(ri.Name)), strings.ToLower(needle)) {
			return true
		}
	}
	return false
}

func sortRecipes(rs []db.Recipe, key string) {
	sort.SliceStable(rs, func(i, j int) bool {
		a, b := rs[i], rs[j]
		createdBefore := func() bool {
			if !a.CreatedAt.Time.Equal(b.CreatedAt.Time) {
				return a.CreatedAt.Time.After(b.CreatedAt.Time)
			}
			return pgconv.UUIDString(a.ID) > pgconv.UUIDString(b.ID)
		}
		switch key {
		case "title":
			titleA, titleB := strings.ToLower(strings.Trim(a.Title, " ")), strings.ToLower(strings.Trim(b.Title, " "))
			if titleA != titleB {
				return titleA < titleB
			}
			return createdBefore()
		case "rating":
			if a.Rating != b.Rating {
				return a.Rating > b.Rating
			}
			return createdBefore()
		case "time":
			totalA, totalB := a.PrepSeconds+a.CookSeconds, b.PrepSeconds+b.CookSeconds
			if totalA != totalB {
				return totalA < totalB
			}
			return createdBefore()
		case "favorites":
			if a.FavoriteCount != b.FavoriteCount {
				return a.FavoriteCount > b.FavoriteCount
			}
			return createdBefore()
		default:
			return createdBefore()
		}
	})
}

func (s *fakeStore) ListIngredientsByRecipeIDs(_ context.Context, recipeIDs []pgtype.UUID) ([]db.RecipeIngredient, error) {
	s.listIngredientsBatchCalls++
	var out []db.RecipeIngredient
	for _, id := range recipeIDs {
		out = append(out, s.ingredients[pgconv.UUIDString(id)]...)
	}
	return out, nil
}

func (s *fakeStore) ListStepsByRecipeIDs(_ context.Context, recipeIDs []pgtype.UUID) ([]db.RecipeStep, error) {
	s.listStepsBatchCalls++
	var out []db.RecipeStep
	for _, id := range recipeIDs {
		out = append(out, s.steps[pgconv.UUIDString(id)]...)
	}
	return out, nil
}

func (s *fakeStore) ListFavoriteRecipes(_ context.Context, arg db.ListFavoriteRecipesParams) ([]db.Recipe, error) {
	var out []db.Recipe
	for key, fav := range s.favorites {
		if !fav {
			continue
		}
		rid, uid := splitKey(key)
		if uid != pgconv.UUIDString(arg.UserID) {
			continue
		}
		if r, ok := s.recipes[rid]; ok && r.FamilyID == arg.FamilyID {
			out = append(out, r)
		}
	}
	return out, nil
}

func (s *fakeStore) UpdateRecipe(_ context.Context, arg db.UpdateRecipeParams) (db.Recipe, error) {
	r, ok := s.recipes[pgconv.UUIDString(arg.ID)]
	if !ok {
		return db.Recipe{}, pgx.ErrNoRows
	}
	r.Title = arg.Title
	r.Description = arg.Description
	r.CategoryID = arg.CategoryID
	r.SubcategoryID = arg.SubcategoryID
	r.Servings = arg.Servings
	r.PrepSeconds = arg.PrepSeconds
	r.CookSeconds = arg.CookSeconds
	r.Notes = arg.Notes
	r.Rating = arg.Rating
	if arg.Kcal != nil {
		r.Kcal = *arg.Kcal
	}
	if arg.ProteinG != nil {
		r.ProteinG = *arg.ProteinG
	}
	if arg.FatG != nil {
		r.FatG = *arg.FatG
	}
	if arg.CarbsG != nil {
		r.CarbsG = *arg.CarbsG
	}
	s.recipes[pgconv.UUIDString(r.ID)] = r
	return r, nil
}

func (s *fakeStore) SetRecipeRating(_ context.Context, arg db.SetRecipeRatingParams) (db.Recipe, error) {
	r, ok := s.recipes[pgconv.UUIDString(arg.ID)]
	if !ok {
		return db.Recipe{}, pgx.ErrNoRows
	}
	r.Rating = arg.Rating
	s.recipes[pgconv.UUIDString(r.ID)] = r
	return r, nil
}

func (s *fakeStore) UpdateRecipeImage(_ context.Context, arg db.UpdateRecipeImageParams) (db.Recipe, error) {
	r, ok := s.recipes[pgconv.UUIDString(arg.ID)]
	if !ok {
		return db.Recipe{}, pgx.ErrNoRows
	}
	r.ImageUrl = arg.ImageUrl
	s.recipes[pgconv.UUIDString(r.ID)] = r
	return r, nil
}

func (s *fakeStore) DeleteRecipe(_ context.Context, id pgtype.UUID) (int64, error) {
	key := pgconv.UUIDString(id)
	if _, ok := s.recipes[key]; !ok {
		return 0, nil
	}
	delete(s.recipes, key)
	delete(s.ingredients, key)
	delete(s.steps, key)
	return 1, nil
}

func (s *fakeStore) IncrementCommentCount(_ context.Context, id pgtype.UUID) error {
	if err := s.fail("IncrementCommentCount"); err != nil {
		return err
	}
	r, ok := s.recipes[pgconv.UUIDString(id)]
	if ok {
		r.CommentCount++
		s.recipes[pgconv.UUIDString(id)] = r
	}
	return nil
}

func (s *fakeStore) AddIngredient(_ context.Context, arg db.AddIngredientParams) error {
	if err := s.fail("AddIngredient"); err != nil {
		return err
	}
	s.ingredients[pgconv.UUIDString(arg.RecipeID)] = append(
		s.ingredients[pgconv.UUIDString(arg.RecipeID)],
		db.RecipeIngredient(arg),
	)
	return nil
}

func (s *fakeStore) AddStep(_ context.Context, arg db.AddStepParams) error {
	if err := s.fail("AddStep"); err != nil {
		return err
	}
	s.steps[pgconv.UUIDString(arg.RecipeID)] = append(
		s.steps[pgconv.UUIDString(arg.RecipeID)],
		db.RecipeStep(arg),
	)
	return nil
}

func (s *fakeStore) ListIngredients(_ context.Context, recipeID pgtype.UUID) ([]db.RecipeIngredient, error) {
	return s.ingredients[pgconv.UUIDString(recipeID)], nil
}

func (s *fakeStore) ListSteps(_ context.Context, recipeID pgtype.UUID) ([]db.RecipeStep, error) {
	return s.steps[pgconv.UUIDString(recipeID)], nil
}

func (s *fakeStore) DeleteIngredients(_ context.Context, recipeID pgtype.UUID) error {
	delete(s.ingredients, pgconv.UUIDString(recipeID))
	return nil
}

func (s *fakeStore) DeleteSteps(_ context.Context, recipeID pgtype.UUID) error {
	delete(s.steps, pgconv.UUIDString(recipeID))
	return nil
}

func (s *fakeStore) AddFavorite(_ context.Context, arg db.AddFavoriteParams) error {
	s.favorites[favKey(arg.RecipeID, arg.UserID)] = true
	return nil
}

func (s *fakeStore) RemoveFavorite(_ context.Context, arg db.RemoveFavoriteParams) error {
	delete(s.favorites, favKey(arg.RecipeID, arg.UserID))
	return nil
}

func (s *fakeStore) IsFavorite(_ context.Context, arg db.IsFavoriteParams) (bool, error) {
	if !s.recipeLocked {
		return false, errors.New("favorite read requires a recipe lock")
	}
	return s.favorites[favKey(arg.RecipeID, arg.UserID)], nil
}

func (s *fakeStore) IncrementFavoriteCount(_ context.Context, id pgtype.UUID) error {
	if err := s.fail("IncrementFavoriteCount"); err != nil {
		return err
	}
	r, ok := s.recipes[pgconv.UUIDString(id)]
	if ok {
		r.FavoriteCount++
		s.recipes[pgconv.UUIDString(id)] = r
	}
	return nil
}

func (s *fakeStore) DecrementFavoriteCount(_ context.Context, id pgtype.UUID) error {
	if err := s.fail("DecrementFavoriteCount"); err != nil {
		return err
	}
	r, ok := s.recipes[pgconv.UUIDString(id)]
	if ok {
		r.FavoriteCount--
		s.recipes[pgconv.UUIDString(id)] = r
	}
	return nil
}

func (s *fakeStore) AddComment(_ context.Context, arg db.AddCommentParams) (db.RecipeComment, error) {
	c := db.RecipeComment{
		ID:        pgconv.MustUUID(newUUID()),
		RecipeID:  arg.RecipeID,
		UserID:    arg.UserID,
		Body:      arg.Body,
		CreatedAt: pgtype.Timestamptz{Valid: true},
	}
	s.comments[pgconv.UUIDString(c.ID)] = c
	return c, nil
}

func (s *fakeStore) ListComments(_ context.Context, recipeID pgtype.UUID) ([]db.RecipeComment, error) {
	var out []db.RecipeComment
	for _, c := range s.comments {
		if pgconv.UUIDString(c.RecipeID) == pgconv.UUIDString(recipeID) {
			out = append(out, c)
		}
	}
	return out, nil
}

func (s *fakeStore) PlanMeal(_ context.Context, arg db.PlanMealParams) (db.MealPlanEntry, error) {
	e := db.MealPlanEntry{
		ID:        pgconv.MustUUID(newUUID()),
		FamilyID:  arg.FamilyID,
		RecipeID:  arg.RecipeID,
		PlanDate:  arg.PlanDate,
		Slot:      arg.Slot,
		Servings:  arg.Servings,
		CreatedAt: pgtype.Timestamptz{Valid: true},
	}
	s.mealPlan[pgconv.UUIDString(e.ID)] = e
	return e, nil
}

func (s *fakeStore) ListMealPlan(_ context.Context, arg db.ListMealPlanParams) ([]db.MealPlanEntry, error) {
	var out []db.MealPlanEntry
	for _, e := range s.mealPlan {
		if pgconv.UUIDString(e.FamilyID) != pgconv.UUIDString(arg.FamilyID) {
			continue
		}
		out = append(out, e)
	}
	return out, nil
}

func (s *fakeStore) RemoveMealPlanEntry(_ context.Context, arg db.RemoveMealPlanEntryParams) (int64, error) {
	key := pgconv.UUIDString(arg.ID)
	if _, ok := s.mealPlan[key]; !ok {
		return 0, nil
	}
	if pgconv.UUIDString(s.mealPlan[key].FamilyID) != pgconv.UUIDString(arg.FamilyID) {
		return 0, nil
	}
	delete(s.mealPlan, key)
	return 1, nil
}

func (s *fakeStore) TotalIngredients(_ context.Context, arg db.TotalIngredientsParams) ([]db.TotalIngredientsRow, error) {
	totals := map[string]db.TotalIngredientsRow{}
	for _, e := range s.mealPlan {
		if pgconv.UUIDString(e.FamilyID) != pgconv.UUIDString(arg.FamilyID) {
			continue
		}
		ings := s.ingredients[pgconv.UUIDString(e.RecipeID)]
		r := s.recipes[pgconv.UUIDString(e.RecipeID)]
		scale := 1.0
		if e.Servings > 0 && r.Servings > 0 {
			scale = float64(e.Servings) / float64(r.Servings)
		}
		for _, ri := range ings {
			key := ri.Name + "|" + ri.Unit
			existing, ok := totals[key]
			if !ok {
				existing = db.TotalIngredientsRow{Name: ri.Name, Unit: ri.Unit, TotalAmount: "0"}
			}
			existing.TotalAmount = fmt.Sprintf("%.2f", parseFloat(existing.TotalAmount)+float64(len(ri.Name))*scale)
			totals[key] = existing
		}
	}
	var out []db.TotalIngredientsRow
	for _, t := range totals {
		out = append(out, t)
	}
	return out, nil
}

func (s *fakeStore) SumIngredientsForBasket(
	_ context.Context, arg db.SumIngredientsForBasketParams,
) ([]db.SumIngredientsForBasketRow, error) {
	totals := map[string]db.SumIngredientsForBasketRow{}
	for i, id := range arg.RecipeIds {
		key := pgconv.UUIDString(id)
		r, ok := s.recipes[key]
		if !ok || pgconv.UUIDString(r.FamilyID) != pgconv.UUIDString(arg.FamilyID) {
			continue
		}
		scale := 1.0
		if i < len(arg.ServingsList) && arg.ServingsList[i] > 0 && r.Servings > 0 {
			scale = float64(arg.ServingsList[i]) / float64(r.Servings)
		}
		for _, ri := range s.ingredients[key] {
			k := ri.Name + "|" + ri.Unit
			existing, ok := totals[k]
			if !ok {
				existing = db.SumIngredientsForBasketRow{Name: ri.Name, Unit: ri.Unit, TotalAmount: "0"}
			}
			existing.TotalAmount = fmt.Sprintf("%.2f", parseFloat(existing.TotalAmount)+parseFloat(ri.Amount)*scale)
			totals[k] = existing
		}
	}
	out := make([]db.SumIngredientsForBasketRow, 0, len(totals))
	for _, t := range totals {
		out = append(out, t)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

type recorder struct{ store *fakeStore }

func (r *recorder) sawSubject(s events.Subject) bool {
	for _, got := range r.store.outboxSubjects {
		if got == s {
			return true
		}
	}
	return false
}

func (s *fakeStore) LockRecipeEventFamily(context.Context, string) error { return nil }

func (s *fakeStore) EnqueueRecipeEvent(_ context.Context, arg db.EnqueueRecipeEventParams) (pgtype.UUID, error) {
	if err := s.fail("EnqueueRecipeEvent"); err != nil {
		return pgtype.UUID{}, err
	}
	s.outboxSubjects = append(s.outboxSubjects, events.Subject(arg.Subject))
	return pgconv.MustUUID(newUUID()), nil
}

func (s *fakeStore) ClaimRecipeEvent(context.Context) (db.ClaimRecipeEventRow, error) {
	return db.ClaimRecipeEventRow{}, pgx.ErrNoRows
}

func (s *fakeStore) MarkRecipeEventPublished(context.Context, pgtype.UUID) error { return nil }

func (s *fakeStore) RecordRecipeEventFailure(context.Context, db.RecordRecipeEventFailureParams) error {
	return nil
}

func (s *fakeStore) DeadLetterRecipeEvent(context.Context, db.DeadLetterRecipeEventParams) error {
	return nil
}

var errBoom = errors.New("boom")

var uuidCounter int

func newUUID() string {
	uuidCounter++
	return fmt.Sprintf("00000000-0000-4000-8000-%012d", uuidCounter)
}

func splitKey(key string) (string, string) {
	for i, c := range key {
		if c == '|' {
			return key[:i], key[i+1:]
		}
	}
	return key, ""
}

func parseFloat(s string) float64 {
	f, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
	if err != nil {
		return 0
	}
	return f
}

func (s *fakeStore) InTx(_ context.Context, fn func(db.Querier) error) error {
	s.txMu.Lock()
	defer s.txMu.Unlock()
	s.inTx = true
	s.recipeLocked = false
	defer func() { s.inTx = false; s.recipeLocked = false }()
	undo := s.snapshot()
	if err := fn(s); err != nil {
		undo()
		return err
	}
	return nil
}

func (s *fakeStore) snapshot() func() {
	categories := maps.Clone(s.categories)
	subcategories := maps.Clone(s.subcategories)
	recipes := maps.Clone(s.recipes)
	favorites := maps.Clone(s.favorites)
	comments := maps.Clone(s.comments)
	mealPlan := maps.Clone(s.mealPlan)
	outboxSubjects := slices.Clone(s.outboxSubjects)

	ingredients := make(map[string][]db.RecipeIngredient, len(s.ingredients))
	for k, v := range s.ingredients {
		ingredients[k] = slices.Clone(v)
	}
	steps := make(map[string][]db.RecipeStep, len(s.steps))
	for k, v := range s.steps {
		steps[k] = slices.Clone(v)
	}

	return func() {
		s.categories, s.subcategories, s.recipes = categories, subcategories, recipes
		s.favorites, s.comments, s.mealPlan = favorites, comments, mealPlan
		s.outboxSubjects = outboxSubjects
		s.ingredients, s.steps = ingredients, steps
	}
}

func (s *fakeStore) GetCategory(_ context.Context, id pgtype.UUID) (db.RecipeCategory, error) {
	category, ok := s.categories[pgconv.UUIDString(id)]
	if !ok {
		return db.RecipeCategory{}, pgx.ErrNoRows
	}
	return category, nil
}

func (s *fakeStore) GetRecipeForUpdate(ctx context.Context, id pgtype.UUID) (db.Recipe, error) {
	if !s.inTx {
		return db.Recipe{}, errors.New("recipe lock requires a transaction")
	}
	s.recipeLocked = true
	return s.GetRecipe(ctx, id)
}

func (s *fakeStore) OldestUnpublishedRecipeEventAge(context.Context) (float64, error) { return 0, nil }
