package outbox

import (
	"context"
	"errors"
	"log/slog"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	recipesv1 "github.com/nnc/family-manager/sdk/go/recipes/v1"
	"github.com/nnc/family-manager/services/recipes/db"
)

type fakeTx struct{ q db.Querier }

func (f fakeTx) InTx(ctx context.Context, fn func(db.Querier) error) error { return fn(f.q) }

type fakeQueries struct {
	db.Querier
	row      db.ClaimRecipeEventRow
	claimErr error
	marked   bool
	failure  *db.RecordRecipeEventFailureParams

	deadLettered *db.DeadLetterRecipeEventParams
}

func (f *fakeQueries) ClaimRecipeEvent(context.Context) (db.ClaimRecipeEventRow, error) {
	if f.claimErr != nil {
		return db.ClaimRecipeEventRow{}, f.claimErr
	}
	return f.row, nil
}

func (f *fakeQueries) MarkRecipeEventPublished(context.Context, pgtype.UUID) error {
	f.marked = true
	return nil
}

func (f *fakeQueries) RecordRecipeEventFailure(_ context.Context, arg db.RecordRecipeEventFailureParams) error {
	f.failure = &arg
	return nil
}

type fakePublisher struct {
	id      string
	subject events.Subject
	message proto.Message
	err     error
}

func (f *fakePublisher) PublishWithID(_ context.Context, subject events.Subject, id string, msg proto.Message) error {
	f.subject, f.id, f.message = subject, id, msg
	return f.err
}

func TestRelayPublishesAndMarksAfterAck(t *testing.T) {
	payload, err := protojson.Marshal(&recipesv1.RecipeCreatedEvent{RecipeId: "recipe-1"})
	if err != nil {
		t.Fatal(err)
	}
	q := &fakeQueries{row: db.ClaimRecipeEventRow{
		ID:      pgconv.MustUUID("00000000-0000-4000-8000-000000000001"),
		Subject: string(events.SubjectRecipesRecipeCreated), Payload: payload,
	}}
	bus := &fakePublisher{}
	relay := &Relay{tx: fakeTx{q: q}, bus: bus, log: slog.Default()}

	worked, err := relay.ProcessOne(context.Background())
	if err != nil || !worked {
		t.Fatalf("ProcessOne() = (%t, %v), want (true, nil)", worked, err)
	}
	if !q.marked {
		t.Fatal("event was not marked after successful publish")
	}
	if bus.id != "00000000-0000-4000-8000-000000000001" || bus.subject != events.SubjectRecipesRecipeCreated {
		t.Fatalf("published event identity = (%q, %q)", bus.id, bus.subject)
	}
	got, ok := bus.message.(*recipesv1.RecipeCreatedEvent)
	if !ok || got.RecipeId != "recipe-1" {
		t.Fatalf("published message = %#v", bus.message)
	}
}

func TestRelayPersistsPublishFailureWithoutMarking(t *testing.T) {
	payload, err := protojson.Marshal(&recipesv1.RecipeUpdatedEvent{RecipeId: "recipe-1"})
	if err != nil {
		t.Fatal(err)
	}
	q := &fakeQueries{row: db.ClaimRecipeEventRow{
		ID:      pgconv.MustUUID("00000000-0000-4000-8000-000000000002"),
		Subject: string(events.SubjectRecipesRecipeUpdated), Payload: payload,
	}}
	bus := &fakePublisher{err: errors.New("broker unavailable")}
	relay := &Relay{tx: fakeTx{q: q}, bus: bus, log: slog.Default()}

	worked, err := relay.ProcessOne(context.Background())
	if err != nil || !worked {
		t.Fatalf("ProcessOne() = (%t, %v), want (true, nil)", worked, err)
	}
	if q.marked {
		t.Fatal("failed event was marked published")
	}
	if q.failure == nil || q.failure.LastError != "broker unavailable" {
		t.Fatalf("persisted failure = %#v", q.failure)
	}
}

func (f *fakeQueries) DeadLetterRecipeEvent(_ context.Context, arg db.DeadLetterRecipeEventParams) error {
	f.deadLettered = &arg
	return nil
}

func TestRelayDeadLettersPoisonRowAfterMaxAttempts(t *testing.T) {
	q := &fakeQueries{row: db.ClaimRecipeEventRow{
		ID:      pgconv.MustUUID("00000000-0000-4000-8000-000000000003"),
		Subject: string(events.SubjectRecipesRecipeUpdated), Payload: []byte(`{`), Attempts: MaxPoisonAttempts - 1,
	}}
	bus := &fakePublisher{}
	relay := &Relay{tx: fakeTx{q: q}, bus: bus, log: slog.Default()}

	worked, err := relay.ProcessOne(context.Background())
	if err != nil || !worked {
		t.Fatalf("ProcessOne() = (%t, %v), want (true, nil)", worked, err)
	}
	if q.deadLettered == nil || q.failure != nil || q.marked {
		t.Fatalf("deadLettered=%v failure=%v marked=%t", q.deadLettered, q.failure, q.marked)
	}
}

func TestRelayRetriesPoisonRowBelowMaxAttempts(t *testing.T) {
	q := &fakeQueries{row: db.ClaimRecipeEventRow{
		ID:      pgconv.MustUUID("00000000-0000-4000-8000-000000000004"),
		Subject: string(events.SubjectRecipesRecipeUpdated), Payload: []byte(`{`), Attempts: 1,
	}}
	relay := &Relay{tx: fakeTx{q: q}, bus: &fakePublisher{}, log: slog.Default()}

	if _, err := relay.ProcessOne(context.Background()); err != nil {
		t.Fatal(err)
	}
	if q.deadLettered != nil || q.failure == nil {
		t.Fatalf("deadLettered=%v failure=%v", q.deadLettered, q.failure)
	}
}

func TestRelayNeverDeadLettersRowsFromANewerBuild(t *testing.T) {
	for _, row := range []db.ClaimRecipeEventRow{
		{Subject: "recipes.unknown.thing", Payload: []byte(`{}`)},
		{Subject: string(events.SubjectRecipesRecipeUpdated), Payload: []byte(`{"addedLater":1}`)},
	} {
		row.ID = pgconv.MustUUID("00000000-0000-4000-8000-000000000006")
		row.Attempts = 500
		q := &fakeQueries{row: row}
		relay := &Relay{tx: fakeTx{q: q}, bus: &fakePublisher{}, log: slog.Default()}
		if _, err := relay.ProcessOne(context.Background()); err != nil {
			t.Fatal(err)
		}
		if q.deadLettered != nil || q.failure == nil {
			t.Fatalf("%s: deadLettered=%v failure=%v", row.Subject, q.deadLettered, q.failure)
		}
	}
}

func TestRelayNeverDeadLettersTransientPublishFailures(t *testing.T) {
	payload, err := protojson.Marshal(&recipesv1.RecipeUpdatedEvent{RecipeId: "recipe-1"})
	if err != nil {
		t.Fatal(err)
	}
	q := &fakeQueries{row: db.ClaimRecipeEventRow{
		ID:      pgconv.MustUUID("00000000-0000-4000-8000-000000000005"),
		Subject: string(events.SubjectRecipesRecipeUpdated), Payload: payload, Attempts: 500,
	}}
	relay := &Relay{tx: fakeTx{q: q}, bus: &fakePublisher{err: errors.New("down")}, log: slog.Default()}

	if _, err := relay.ProcessOne(context.Background()); err != nil {
		t.Fatal(err)
	}
	if q.deadLettered != nil || q.failure == nil {
		t.Fatalf("deadLettered=%v failure=%v", q.deadLettered, q.failure)
	}
}

func TestRelayStopsWhenOutboxIsEmpty(t *testing.T) {
	q := &fakeQueries{claimErr: pgx.ErrNoRows}
	relay := &Relay{tx: fakeTx{q: q}, bus: &fakePublisher{}}

	worked, err := relay.ProcessOne(context.Background())
	if err != nil || worked {
		t.Fatalf("ProcessOne() = (%t, %v), want (false, nil)", worked, err)
	}
}
