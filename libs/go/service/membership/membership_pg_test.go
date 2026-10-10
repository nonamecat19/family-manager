package membership

import (
	"context"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/database/pgtest"
	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
)

const testDatabaseEnv = "SERVICE_TEST_DATABASE_URL"

const schema = `
CREATE TABLE IF NOT EXISTS membership_test_revisions (
    family_id UUID NOT NULL,
    user_id UUID NOT NULL,
    revision BIGINT NOT NULL,
    removed BOOLEAN NOT NULL,
    PRIMARY KEY (family_id, user_id)
);`

func apply(pool *pgxpool.Pool) func(context.Context, Change) error {
	return func(ctx context.Context, c Change) error {
		_, err := pool.Exec(ctx, `
INSERT INTO membership_test_revisions (family_id, user_id, revision, removed)
VALUES ($1, $2, $3, $4)
ON CONFLICT (family_id, user_id) DO UPDATE
SET revision = EXCLUDED.revision, removed = EXCLUDED.removed
WHERE membership_test_revisions.revision < EXCLUDED.revision`, c.Family, c.User, c.Revision, c.Removed)
		return err
	}
}

func lookup(pool *pgxpool.Pool) Lookup {
	return func(ctx context.Context, family, user pgtype.UUID) (Revision, error) {
		var r Revision
		err := pool.QueryRow(ctx,
			`SELECT revision, removed FROM membership_test_revisions WHERE family_id = $1 AND user_id = $2`,
			family, user).Scan(&r.Revision, &r.Removed)
		return r, err
	}
}

func TestProjectionAndCheckAgainstPostgres(t *testing.T) {
	pool := pgtest.Pool(t, testDatabaseEnv, nil, "")
	ctx := context.Background()
	if _, err := pool.Exec(ctx, schema); err != nil {
		t.Fatal(err)
	}
	family, user := pgtest.UUID(t), pgtest.UUID(t)
	p := New(Options{Apply: apply(pool)})
	ended := func(generation int64) bool {
		t.Helper()
		e, err := lookup(pool).Ended(ctx, family, user, generation)
		if err != nil {
			t.Fatal(err)
		}
		return e
	}
	send := func(subject events.Subject, m proto.Message) {
		t.Helper()
		payload, err := proto.Marshal(m)
		if err != nil {
			t.Fatal(err)
		}
		if err := p.Handle(ctx, subject, payload); err != nil {
			t.Fatal(err)
		}
	}
	fid, uid := pgconv.UUIDString(family), pgconv.UUIDString(user)

	if ended(0) {
		t.Fatal("no row must not end a membership")
	}
	send(events.SubjectFamilyMemberJoined, &familyv1.MemberJoinedEvent{FamilyId: fid, UserId: uid, Revision: 1})
	if ended(0) {
		t.Fatal("a join must not end a membership")
	}
	send(events.SubjectFamilyMemberRemoved, &familyv1.MemberRemovedEvent{FamilyId: fid, UserId: uid, Revision: 2})
	if !ended(1) {
		t.Fatal("a removal newer than the token must end it")
	}
	if ended(2) || ended(3) {
		t.Fatal("a token at or after the removal must stay valid")
	}
	send(events.SubjectFamilyMemberJoined, &familyv1.MemberJoinedEvent{FamilyId: fid, UserId: uid, Revision: 1})
	if !ended(1) {
		t.Fatal("an older join replayed after the removal must not revive the membership")
	}
	send(events.SubjectFamilyMemberJoined, &familyv1.MemberJoinedEvent{FamilyId: fid, UserId: uid, Revision: 3})
	if ended(1) {
		t.Fatal("a newer join must revive the membership")
	}
}
