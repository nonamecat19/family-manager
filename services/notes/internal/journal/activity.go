package journal

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
)

var ErrNoActor = errors.New("journal: the caller's subject is not a user id")

func Record(ctx context.Context, conn db.DBTX, family pgtype.UUID, noteID int64, actor pgtype.UUID,
	kind notesv1.ActivityKind, detail string, at time.Time) (db.NoteActivity, error) {
	if !actor.Valid {
		return db.NoteActivity{}, ErrNoActor
	}
	row, err := db.New(conn).InsertActivity(ctx, db.InsertActivityParams{
		FamilyID:    family,
		NoteID:      noteID,
		ActorUserID: actor,
		Kind:        int16(kind),
		Detail:      detail,
		At:          pgconv.TimestampFrom(at),
	})
	if err != nil {
		return db.NoteActivity{}, fmt.Errorf("record activity: %w", err)
	}
	return row, nil
}

func ForNote(ctx context.Context, conn db.DBTX, family pgtype.UUID, noteID int64, limit int32) ([]db.NoteActivity, error) {
	rows, err := db.New(conn).ActivityForNote(ctx, db.ActivityForNoteParams{FamilyID: family, NoteID: noteID, RowLimit: limit})
	if err != nil {
		return nil, fmt.Errorf("activity for note: %w", err)
	}
	return rows, nil
}

type Edit struct {
	Kind   notesv1.ActivityKind
	Detail string
}

var edited = Edit{Kind: notesv1.ActivityKind_ACTIVITY_KIND_EDITED}

const unrecognized notesv1.BlockType = -1

func ClassifyEdit(oldTitle string, oldBlocks []*notesv1.Block, newTitle string, newBlocks []*notesv1.Block,
	preview func(string) string) Edit {
	if oldTitle != newTitle || len(oldBlocks) != len(newBlocks) {
		return edited
	}
	toggled := -1
	for i := range newBlocks {
		before, after := oldBlocks[i], newBlocks[i]
		if !sameContent(before, after) {
			return edited
		}
		if before.GetChecked() != after.GetChecked() {
			if toggled >= 0 {
				return edited
			}
			toggled = i
		}
	}
	if toggled < 0 || blockType(newBlocks[toggled]) != notesv1.BlockType_BLOCK_TYPE_TODO {
		return edited
	}
	block := newBlocks[toggled]
	kind := notesv1.ActivityKind_ACTIVITY_KIND_TASK_UNCHECKED
	if block.GetChecked() {
		kind = notesv1.ActivityKind_ACTIVITY_KIND_TASK_CHECKED
	}
	return Edit{Kind: kind, Detail: preview(block.GetText())}
}

func blockType(b *notesv1.Block) notesv1.BlockType {
	t := b.GetType()
	if _, known := notesv1.BlockType_name[int32(t)]; !known {
		return unrecognized
	}
	return t
}

func sameContent(before, after *notesv1.Block) bool {
	return before.GetId() == after.GetId() &&
		blockType(before) == blockType(after) &&
		before.GetText() == after.GetText() &&
		before.GetLevel() == after.GetLevel() &&
		before.GetImageUrl() == after.GetImageUrl() &&
		before.GetLanguage() == after.GetLanguage() &&
		proto.Equal(formatting(before), formatting(after))
}

func formatting(b *notesv1.Block) *notesv1.Formatting {
	if f := b.GetFormatting(); f != nil {
		return f
	}
	return &notesv1.Formatting{}
}
