package store

import (
	"context"
	"errors"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/nnc/family-manager/services/tasks/db"
)

func TestTaskDifficultyIsOptionalAndChecked(t *testing.T) {
	p := pool(t)
	q := New(p).Queries()
	ctx := context.Background()
	fam := uuid(t, "aaaaaaaa-0000-4000-8000-000000000141")
	user := uuid(t, "aaaaaaaa-0000-4000-8000-000000000142")
	clean := func() { _, _ = p.Exec(ctx, "DELETE FROM tasks WHERE family_id = $1", fam) }
	clean()
	t.Cleanup(clean)

	plain, err := q.CreateTask(ctx, db.CreateTaskParams{
		FamilyID: fam, Title: "plain", Priority: "medium", CreatedByUserID: user,
	})
	if err != nil {
		t.Fatal(err)
	}
	if plain.Difficulty != nil {
		t.Fatalf("difficulty = %q, want none", *plain.Difficulty)
	}

	hard := "hard"
	task, err := q.CreateTask(ctx, db.CreateTaskParams{
		FamilyID: fam, Title: "hard", Priority: "medium", CreatedByUserID: user, Difficulty: &hard,
	})
	if err != nil || task.Difficulty == nil || *task.Difficulty != hard {
		t.Fatalf("create hard = %v, %v", task.Difficulty, err)
	}

	cleared, err := q.UpdateTask(ctx, db.UpdateTaskParams{
		ID: task.ID, FamilyID: fam, Title: task.Title, Notes: task.Notes, Priority: task.Priority,
	})
	if err != nil || cleared.Difficulty != nil {
		t.Fatalf("clear = %v, %v", cleared.Difficulty, err)
	}

	extreme := "extreme"
	_, err = q.CreateTask(ctx, db.CreateTaskParams{
		FamilyID: fam, Title: "extreme", Priority: "medium", CreatedByUserID: user, Difficulty: &extreme,
	})
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23514" {
		t.Fatalf("unknown difficulty = %v, want a check violation", err)
	}
}
