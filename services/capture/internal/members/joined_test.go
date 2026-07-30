package members

import (
	"context"
	"io"
	"log/slog"
	"testing"

	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/capture/db"
)

func (q *fakeQuerier) ApplyCaptureMemberJoined(_ context.Context, arg db.ApplyCaptureMemberJoinedParams) (db.ApplyCaptureMemberJoinedRow, error) {
	if arg.Revision <= q.revision {
		return db.ApplyCaptureMemberJoinedRow{}, pgx.ErrNoRows
	}
	q.revision, q.generation, q.active = arg.Revision, arg.MembershipGeneration, true
	return db.ApplyCaptureMemberJoinedRow{Revision: q.revision, MembershipGeneration: q.generation, Active: q.active}, nil
}

func TestMemberJoinedProjectsOnlyIncreasingRevision(t *testing.T) {
	removed, store := newTestHandler(t, 0, "", nil)
	joined := NewMemberJoined(removed.store, slog.New(slog.NewTextHandler(io.Discard, nil)))
	for _, event := range []*familyv1.MemberJoinedEvent{
		{FamilyId: testFamilyID, UserId: testUserID, Revision: 2, MembershipGeneration: 2},
		{FamilyId: testFamilyID, UserId: testUserID, Revision: 1, MembershipGeneration: 1},
		{FamilyId: testFamilyID, UserId: testUserID, Revision: 2, MembershipGeneration: 2},
	} {
		payload, err := proto.Marshal(event)
		if err != nil {
			t.Fatal(err)
		}
		if err := joined.Handle(context.Background(), events.SubjectFamilyMemberJoined, payload); err != nil {
			t.Fatal(err)
		}
	}
	if store.q.revision != 2 || store.q.generation != 2 || !store.q.active {
		t.Fatalf("membership = revision %d generation %d active %v", store.q.revision, store.q.generation, store.q.active)
	}
}
