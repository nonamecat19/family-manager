package store

import (
	"context"
	"errors"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/services/tasks/db"
)

func TestOneTaskPerCreatorAndNoteBlock(t *testing.T) {
	p := pool(t)
	q := New(p).Queries()
	ctx := context.Background()
	fam := uuid(t, "aaaaaaaa-0000-4000-8000-000000000027")
	user := uuid(t, "aaaaaaaa-0000-4000-8000-000000000028")
	partner := uuid(t, "aaaaaaaa-0000-4000-8000-000000000029")
	clean := func() { _, _ = p.Exec(ctx, "DELETE FROM tasks WHERE family_id = $1", fam) }
	clean()
	t.Cleanup(clean)

	note, block := "42", "b1"
	create := func(creator pgtype.UUID) (db.Task, error) {
		return q.CreateTaskFromNote(ctx, db.CreateTaskFromNoteParams{
			FamilyID: fam, Title: "milk", Priority: "medium", CreatedByUserID: creator,
			SourceNoteID: &note, SourceBlockID: &block,
		})
	}
	first, err := create(user)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := create(user); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("second create = %v, want no rows", err)
	}
	found, err := q.GetTaskBySource(ctx, db.GetTaskBySourceParams{
		FamilyID: fam, CreatedByUserID: user, SourceNoteID: &note, SourceBlockID: &block,
	})
	if err != nil || found.ID != first.ID {
		t.Fatalf("by source = %v, %v", found.ID, err)
	}
	if _, err := create(partner); err != nil {
		t.Fatalf("another creator: %v", err)
	}

	for range 2 {
		if _, err := q.CreateTask(ctx, db.CreateTaskParams{
			FamilyID: fam, Title: "plain", Priority: "medium", CreatedByUserID: user,
		}); err != nil {
			t.Fatalf("a task without a source: %v", err)
		}
	}

	rows, err := q.GetTasksByIDs(ctx, db.GetTasksByIDsParams{FamilyID: fam, Ids: []pgtype.UUID{first.ID, fam}})
	if err != nil || len(rows) != 1 {
		t.Fatalf("by ids = %d, %v", len(rows), err)
	}
	rows, err = q.GetTasksByIDs(ctx, db.GetTasksByIDsParams{FamilyID: user, Ids: []pgtype.UUID{first.ID}})
	if err != nil || len(rows) != 0 {
		t.Fatalf("another family by ids = %d, %v", len(rows), err)
	}
}
