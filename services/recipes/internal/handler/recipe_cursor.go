package handler

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/services/recipes/db"
)

const (
	defaultRecipePageSize = 30
	maxRecipePageSize     = 100
)

type recipeCursor struct {
	Version   int    `json:"v"`
	Sort      string `json:"s"`
	Title     string `json:"t"`
	SortValue int32  `json:"n"`
	CreatedAt string `json:"c"`
	ID        string `json:"i"`
}

func decodeRecipeCursor(value, sort string) (recipeCursor, error) {
	if len(value) > 1024 {
		return recipeCursor{}, errors.New("cursor is too long")
	}
	data, err := base64.RawURLEncoding.DecodeString(value)
	if err != nil {
		return recipeCursor{}, errors.New("cursor is invalid")
	}
	var cursor recipeCursor
	if err := json.Unmarshal(data, &cursor); err != nil || cursor.Version != 1 || cursor.Sort != sort {
		return recipeCursor{}, errors.New("cursor is invalid for this sort")
	}
	if _, err := time.Parse(time.RFC3339Nano, cursor.CreatedAt); err != nil {
		return recipeCursor{}, errors.New("cursor timestamp is invalid")
	}
	id, err := pgconv.UUID(cursor.ID)
	if err != nil || !id.Valid {
		return recipeCursor{}, errors.New("cursor id is invalid")
	}
	return cursor, nil
}

func encodeRecipeCursor(recipe db.Recipe, sort string) (string, error) {
	createdAt := recipe.CreatedAt.Time
	if !recipe.CreatedAt.Valid {
		return "", errors.New("recipe has no creation timestamp")
	}
	cursor := recipeCursor{
		Version:   1,
		Sort:      sort,
		Title:     recipe.Title,
		CreatedAt: createdAt.UTC().Format(time.RFC3339Nano),
		ID:        pgconv.UUIDString(recipe.ID),
	}
	switch sort {
	case "rating":
		cursor.SortValue = int32(recipe.Rating)
	case "time":
		cursor.SortValue = recipe.PrepSeconds + recipe.CookSeconds
	case "favorites":
		cursor.SortValue = recipe.FavoriteCount
	}
	data, err := json.Marshal(cursor)
	if err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(data), nil
}

func recipeCursorParams(cursor recipeCursor) (pgtype.Timestamptz, pgtype.UUID, error) {
	createdAt, err := time.Parse(time.RFC3339Nano, cursor.CreatedAt)
	if err != nil {
		return pgtype.Timestamptz{}, pgtype.UUID{}, err
	}
	id, err := pgconv.UUID(cursor.ID)
	if err != nil || !id.Valid {
		return pgtype.Timestamptz{}, pgtype.UUID{}, errors.New("cursor id is invalid")
	}
	return pgtype.Timestamptz{Time: createdAt, Valid: true}, id, nil
}
