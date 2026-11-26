package journal

import (
	"context"
	"fmt"
	"math"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/services/notes/db"
)

const (
	VersionInterval  = 10 * time.Minute
	VersionRetention = 90 * 24 * time.Hour
	AlwaysKept       = 20
	NewestVersion    = math.MaxInt64
)

type Version struct {
	ID           int64
	NoteID       int64
	AuthorUserID pgtype.UUID
	EditorUserID pgtype.UUID
	Title        string
	Blocks       string
	CreatedAt    time.Time
}

type NoteSnapshot struct {
	ID           int64
	FamilyID     pgtype.UUID
	Title        string
	Blocks       *string
	Content      *string
	Owner        pgtype.UUID
	LastEditedBy pgtype.UUID
}

type Canonical func(blocks, content *string) (string, error)

type Versions struct {
	Canonical Canonical
	Now       func() time.Time
}

func (v Versions) now() time.Time {
	if v.Now == nil {
		return time.Now()
	}
	return v.Now()
}

func (v Versions) BeforeEdit(ctx context.Context, conn db.DBTX, note NoteSnapshot, editor pgtype.UUID) error {
	latest, err := latestVersion(ctx, conn, note.ID)
	if err != nil {
		return err
	}
	recent := latest != nil &&
		editor.Valid && latest.EditorUserID.Valid && editor.Bytes == latest.EditorUserID.Bytes &&
		latest.CreatedAt.After(v.now().Add(-VersionInterval))
	if recent {
		return nil
	}
	return v.store(ctx, conn, note, editor, latest)
}

func (v Versions) BeforeReplace(ctx context.Context, conn db.DBTX, note NoteSnapshot, editor pgtype.UUID) error {
	latest, err := latestVersion(ctx, conn, note.ID)
	if err != nil {
		return err
	}
	return v.store(ctx, conn, note, editor, latest)
}

func (v Versions) store(ctx context.Context, conn db.DBTX, note NoteSnapshot, editor pgtype.UUID, latest *Version) error {
	blocks, err := v.Canonical(note.Blocks, note.Content)
	if err != nil {
		return fmt.Errorf("canonical blocks of note %d: %w", note.ID, err)
	}
	if latest != nil && latest.Title == note.Title && latest.Blocks == blocks {
		return nil
	}
	author := note.LastEditedBy
	if !author.Valid {
		author = note.Owner
	}
	if err := db.New(conn).InsertNoteVersion(ctx, db.InsertNoteVersionParams{
		FamilyID:     note.FamilyID,
		NoteID:       note.ID,
		AuthorUserID: author,
		EditorUserID: editor,
		Title:        note.Title,
		Blocks:       blocks,
	}); err != nil {
		return fmt.Errorf("store version of note %d: %w", note.ID, err)
	}
	return nil
}

func latestVersion(ctx context.Context, conn db.DBTX, noteID int64) (*Version, error) {
	page, err := VersionsPage(ctx, conn, noteID, NewestVersion, 1)
	if err != nil {
		return nil, err
	}
	if len(page) == 0 {
		return nil, nil
	}
	return &page[0], nil
}

func VersionsPage(ctx context.Context, conn db.DBTX, noteID, beforeID int64, limit int32) ([]Version, error) {
	rows, err := db.New(conn).NoteVersionsBefore(ctx, db.NoteVersionsBeforeParams{
		NoteID: noteID, BeforeID: beforeID, RowLimit: limit,
	})
	if err != nil {
		return nil, fmt.Errorf("versions of note %d: %w", noteID, err)
	}
	out := make([]Version, 0, len(rows))
	for _, r := range rows {
		out = append(out, Version{
			ID: r.ID, NoteID: r.NoteID, AuthorUserID: r.AuthorUserID, EditorUserID: r.EditorUserID,
			Title: r.Title, Blocks: r.Blocks, CreatedAt: r.CreatedAt.Time,
		})
	}
	return out, nil
}

func FindVersion(ctx context.Context, conn db.DBTX, noteID, versionID int64) (Version, bool, error) {
	rows, err := db.New(conn).FindNoteVersion(ctx, db.FindNoteVersionParams{NoteID: noteID, VersionID: versionID})
	if err != nil {
		return Version{}, false, fmt.Errorf("version %d of note %d: %w", versionID, noteID, err)
	}
	if len(rows) == 0 {
		return Version{}, false, nil
	}
	r := rows[0]
	return Version{
		ID: r.ID, NoteID: r.NoteID, AuthorUserID: r.AuthorUserID, EditorUserID: r.EditorUserID,
		Title: r.Title, Blocks: r.Blocks, CreatedAt: r.CreatedAt.Time,
	}, true, nil
}

func PruneVersions(ctx context.Context, conn Beginner, now time.Time) (int64, error) {
	var pruned int64
	err := pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
		n, err := db.New(tx).PruneNoteVersions(ctx, db.PruneNoteVersionsParams{
			Cutoff: pgconv.TimestampFrom(now.Add(-VersionRetention)),
			Kept:   AlwaysKept,
		})
		if err != nil {
			return fmt.Errorf("prune versions: %w", err)
		}
		pruned = n
		return nil
	})
	return pruned, err
}
