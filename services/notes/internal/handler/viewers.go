package handler

import (
	"context"

	"github.com/jackc/pgx/v5"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/convert"
)

func noteGrant(ctx context.Context, tx pgx.Tx, c Caller, noteID int64) (seenNote, bool, error) {
	rows, err := db.New(tx).NoteLiveInFamily(ctx, db.NoteLiveInFamilyParams{ID: noteID, FamilyID: c.FamilyID})
	if err != nil || len(rows) == 0 {
		return seenNote{}, false, err
	}
	grant, notebook, err := noteAccess(ctx, tx, c, rows[0])
	if err != nil || !grant.Visible {
		return seenNote{}, false, err
	}
	return seenNote{note: rows[0], notebook: notebook, access: grant}, true, nil
}

func hideRemovedTaskText(entries []*notesv1.Activity, blocks []*notesv1.Block) {
	present := map[string]bool{}
	for _, block := range blocks {
		present[convert.Preview(block.GetText())] = true
	}
	for _, entry := range entries {
		switch entry.GetKind() {
		case notesv1.ActivityKind_ACTIVITY_KIND_TASK_CHECKED, notesv1.ActivityKind_ACTIVITY_KIND_TASK_UNCHECKED:
			if !present[entry.GetDetail()] {
				entry.Detail = ""
			}
		}
	}
}
