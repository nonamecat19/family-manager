package retention

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/nnc/family-manager/services/capture/db"
)

type memberQueryResult struct {
	rows []db.ListRetentionMembersRow
	err  error
}

func (q memberQueryResult) ListRetentionMembers(context.Context) ([]db.ListRetentionMembersRow, error) {
	return q.rows, q.err
}

func TestDatabaseMemberLister(t *testing.T) {
	rows := []db.ListRetentionMembersRow{{
		FamilyID: pgtype.UUID{Bytes: [16]byte{1}, Valid: true},
		UserID:   pgtype.UUID{Bytes: [16]byte{2}, Valid: true},
	}}
	members, err := (&databaseMemberLister{queries: memberQueryResult{rows: rows}}).ListRetentionMembers(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(members) != 1 || members[0].FamilyID != rows[0].FamilyID || members[0].UserID != rows[0].UserID {
		t.Fatalf("members = %#v, want mapped row %#v", members, rows[0])
	}
}

func TestDatabaseMemberListerWrapsQueryError(t *testing.T) {
	want := errors.New("database unavailable")
	_, err := (&databaseMemberLister{queries: memberQueryResult{err: want}}).ListRetentionMembers(context.Background())
	if !errors.Is(err, want) || !strings.Contains(err.Error(), "capture retention: list members") {
		t.Fatalf("error = %v, want wrapped query error", err)
	}
}
