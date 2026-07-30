-- name: CreateRecipe :one
INSERT INTO recipes (family_id, title, description, category_id, subcategory_id,
    servings, prep_seconds, cook_seconds, author_user_id, notes, rating,
    kcal, protein_g, fat_g, carbs_g)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
RETURNING *;

-- name: GetRecipe :one
SELECT * FROM recipes
WHERE id = $1;

-- name: ListRecipes :many
SELECT r.* FROM recipes r
WHERE r.family_id = $1
  AND (sqlc.narg('category_id')::uuid IS NULL OR r.category_id = @category_id)
  AND (sqlc.narg('subcategory_id')::uuid IS NULL OR r.subcategory_id = @subcategory_id)
  AND (sqlc.narg('search')::text IS NULL
       OR lower(btrim(r.title)) LIKE '%' || lower(@search) || '%')
  AND (sqlc.narg('ingredient')::text IS NULL OR EXISTS (
        SELECT 1 FROM recipe_ingredients ri
        WHERE ri.recipe_id = r.id
          AND lower(btrim(ri.name)) LIKE '%' || lower(@ingredient) || '%'))
  AND r.rating >= sqlc.arg('min_rating')::int
  AND (sqlc.arg('max_total_seconds')::int = 0
       OR r.prep_seconds + r.cook_seconds <= sqlc.arg('max_total_seconds')::int)
  AND (NOT sqlc.arg('favorite_only')::bool OR EXISTS (
        SELECT 1 FROM recipe_favorites f
        WHERE f.recipe_id = r.id AND f.user_id = sqlc.arg('user_id')::uuid))
  AND (sqlc.narg('cursor_created_at')::timestamptz IS NULL
       OR (sqlc.arg('sort')::text = 'title' AND (
            lower(btrim(r.title)) > lower(btrim(sqlc.arg('cursor_title')::text))
            OR (lower(btrim(r.title)) = lower(btrim(sqlc.arg('cursor_title')::text))
                AND (r.created_at, r.id) < (sqlc.narg('cursor_created_at')::timestamptz, sqlc.narg('cursor_id')::uuid))))
       OR (sqlc.arg('sort')::text = 'rating' AND (
            r.rating < sqlc.arg('cursor_sort_value')::int
            OR (r.rating = sqlc.arg('cursor_sort_value')::int
                AND (r.created_at, r.id) < (sqlc.narg('cursor_created_at')::timestamptz, sqlc.narg('cursor_id')::uuid))))
       OR (sqlc.arg('sort')::text = 'time' AND (
            r.prep_seconds + r.cook_seconds > sqlc.arg('cursor_sort_value')::int
            OR (r.prep_seconds + r.cook_seconds = sqlc.arg('cursor_sort_value')::int
                AND (r.created_at, r.id) < (sqlc.narg('cursor_created_at')::timestamptz, sqlc.narg('cursor_id')::uuid))))
       OR (sqlc.arg('sort')::text = 'favorites' AND (
            r.favorite_count < sqlc.arg('cursor_sort_value')::int
            OR (r.favorite_count = sqlc.arg('cursor_sort_value')::int
                AND (r.created_at, r.id) < (sqlc.narg('cursor_created_at')::timestamptz, sqlc.narg('cursor_id')::uuid))))
       OR (sqlc.arg('sort')::text NOT IN ('title', 'rating', 'time', 'favorites')
           AND (r.created_at, r.id) < (sqlc.narg('cursor_created_at')::timestamptz, sqlc.narg('cursor_id')::uuid)))
ORDER BY
    CASE WHEN sqlc.arg('sort')::text = 'title' THEN lower(btrim(r.title)) END ASC,
    CASE WHEN sqlc.arg('sort')::text = 'rating' THEN r.rating END DESC,
    CASE WHEN sqlc.arg('sort')::text = 'time' THEN r.prep_seconds + r.cook_seconds END ASC,
    CASE WHEN sqlc.arg('sort')::text = 'favorites' THEN r.favorite_count END DESC,
    r.created_at DESC,
    r.id DESC
LIMIT sqlc.arg('page_size')::int;

-- name: ListIngredientsByRecipeIDs :many
SELECT * FROM recipe_ingredients
WHERE recipe_id = ANY(sqlc.arg('recipe_ids')::uuid[])
ORDER BY recipe_id, position;

-- name: ListStepsByRecipeIDs :many
SELECT * FROM recipe_steps
WHERE recipe_id = ANY(sqlc.arg('recipe_ids')::uuid[])
ORDER BY recipe_id, position;

-- name: ListFavoriteRecipes :many
SELECT r.* FROM recipes r
JOIN recipe_favorites f ON f.recipe_id = r.id
WHERE f.user_id = $1 AND r.family_id = $2
ORDER BY f.created_at DESC;

-- name: UpdateRecipe :one
UPDATE recipes
SET title = $2, description = $3, category_id = $4, subcategory_id = $5,
    servings = $6, prep_seconds = $7, cook_seconds = $8, notes = $9, rating = $10,
    kcal      = COALESCE(sqlc.narg('kcal')::int,       kcal),
    protein_g = COALESCE(sqlc.narg('protein_g')::real, protein_g),
    fat_g     = COALESCE(sqlc.narg('fat_g')::real,     fat_g),
    carbs_g   = COALESCE(sqlc.narg('carbs_g')::real,   carbs_g),
    updated_at = NOW()
WHERE id = $1
RETURNING *;

-- name: DeleteRecipe :execrows
DELETE FROM recipes
WHERE id = $1;

-- name: UpdateRecipeImage :one
UPDATE recipes
SET image_url = $2, updated_at = NOW()
WHERE id = $1
RETURNING *;

-- name: SetRecipeRating :one
UPDATE recipes
SET rating = $2, updated_at = NOW()
WHERE id = $1
RETURNING *;

-- name: IncrementCommentCount :exec
UPDATE recipes SET comment_count = comment_count + 1 WHERE id = $1;

-- name: AddIngredient :exec
INSERT INTO recipe_ingredients (recipe_id, position, name, amount, unit)
VALUES ($1, $2, $3, $4, $5);

-- name: AddStep :exec
INSERT INTO recipe_steps (recipe_id, position, instruction, duration_seconds)
VALUES ($1, $2, $3, $4);

-- name: ListIngredients :many
SELECT * FROM recipe_ingredients
WHERE recipe_id = $1
ORDER BY position;

-- name: ListSteps :many
SELECT * FROM recipe_steps
WHERE recipe_id = $1
ORDER BY position;

-- name: DeleteIngredients :exec
DELETE FROM recipe_ingredients WHERE recipe_id = $1;

-- name: DeleteSteps :exec
DELETE FROM recipe_steps WHERE recipe_id = $1;

-- name: GetRecipeForUpdate :one
SELECT * FROM recipes
WHERE id = $1
FOR UPDATE;
