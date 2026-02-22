package outbox

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"strings"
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

	markErr       error
	failureErr    error
	deadLetterErr error
}

func (f *fakeQueries) ClaimRecipeEvent(context.Context) (db.ClaimRecipeEventRow, error) {
	if f.claimErr != nil {
		return db.ClaimRecipeEventRow{}, f.claimErr
	}
	return f.row, nil
}

func (f *fakeQueries) MarkRecipeEventPublished(context.Context, pgtype.UUID) error {
	if f.markErr != nil {
		return f.markErr
	}
	f.marked = true
	return nil
}

func (f *fakeQueries) RecordRecipeEventFailure(_ context.Context, arg db.RecordRecipeEventFailureParams) error {
	if f.failureErr != nil {
		return f.failureErr
	}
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
	relay := New(fakeTx{q: q}, bus, slog.Default())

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
	relay := New(fakeTx{q: q}, bus, slog.Default())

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
	if f.deadLetterErr != nil {
		return f.deadLetterErr
	}
	f.deadLettered = &arg
	return nil
}

func TestRelayDeadLettersPoisonRowAfterMaxAttempts(t *testing.T) {
	q := &fakeQueries{row: db.ClaimRecipeEventRow{
		ID:      pgconv.MustUUID("00000000-0000-4000-8000-000000000003"),
		Subject: string(events.SubjectRecipesRecipeUpdated), Payload: []byte(`{`), Attempts: MaxPoisonAttempts - 1,
	}}
	bus := &fakePublisher{}
	relay := New(fakeTx{q: q}, bus, slog.Default())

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
	relay := New(fakeTx{q: q}, &fakePublisher{}, slog.Default())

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
		relay := New(fakeTx{q: q}, &fakePublisher{}, slog.Default())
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
	relay := New(fakeTx{q: q}, &fakePublisher{err: errors.New("down")}, slog.Default())

	if _, err := relay.ProcessOne(context.Background()); err != nil {
		t.Fatal(err)
	}
	if q.deadLettered != nil || q.failure == nil {
		t.Fatalf("deadLettered=%v failure=%v", q.deadLettered, q.failure)
	}
}

func TestRelayStopsWhenOutboxIsEmpty(t *testing.T) {
	q := &fakeQueries{claimErr: pgx.ErrNoRows}
	relay := New(fakeTx{q: q}, &fakePublisher{}, nil)

	worked, err := relay.ProcessOne(context.Background())
	if err != nil || worked {
		t.Fatalf("ProcessOne() = (%t, %v), want (false, nil)", worked, err)
	}
}

func textLog(out *bytes.Buffer) *slog.Logger {
	return slog.New(slog.NewTextHandler(out, &slog.HandlerOptions{
		ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey {
				return slog.Attr{}
			}
			return a
		},
	}))
}

const textID = "00000000-0000-4000-8000-000000000007"

func textRow(subject events.Subject, payload string, attempts int32) db.ClaimRecipeEventRow {
	return db.ClaimRecipeEventRow{ID: pgconv.MustUUID(textID), Subject: string(subject), Payload: []byte(payload), Attempts: attempts}
}

func TestRelayLogLinesAndStoredErrors(t *testing.T) {
	updated := events.SubjectRecipesRecipeUpdated
	cases := []struct {
		name       string
		row        db.ClaimRecipeEventRow
		publishErr error
		wantLog    string
		wantFailed string
		wantDead   string
	}{
		{
			name:       "publish failure",
			row:        textRow(updated, `{"recipeId":"r"}`, 0),
			publishErr: errors.New("broker unavailable"),
			wantLog:    `level=WARN msg="recipe event publish failed" event_id=` + textID + ` subject=recipes.recipe.updated error="broker unavailable"` + "\n",
			wantFailed: "broker unavailable",
		},
		{
			name:       "unknown subject",
			row:        textRow("recipes.unknown.thing", `{}`, 0),
			wantLog:    `level=WARN msg="recipe event publish failed" event_id=` + textID + ` subject=recipes.unknown.thing error="unknown recipes event subject \"recipes.unknown.thing\""` + "\n",
			wantFailed: `unknown recipes event subject "recipes.unknown.thing"`,
		},
		{
			name:       "unknown field",
			row:        textRow(updated, `{"addedLater":1}`, 0),
			wantLog:    `level=WARN msg="recipe event publish failed" event_id=` + textID + ` subject=recipes.recipe.updated error="decode recipes event \"recipes.recipe.updated\": proto:`,
			wantFailed: `decode recipes event "recipes.recipe.updated": proto:`,
		},
		{
			name:       "corrupt below the limit",
			row:        textRow(updated, `{`, 0),
			wantLog:    `level=WARN msg="recipe event publish failed" event_id=` + textID + ` subject=recipes.recipe.updated error="decode recipes event \"recipes.recipe.updated\": corrupt payload: proto:`,
			wantFailed: `decode recipes event "recipes.recipe.updated": corrupt payload: proto:`,
		},
		{
			name:     "corrupt at the limit",
			row:      textRow(updated, `{`, MaxPoisonAttempts-1),
			wantLog:  `level=ERROR msg="recipe event dead-lettered" event_id=` + textID + ` subject=recipes.recipe.updated error="decode recipes event \"recipes.recipe.updated\": corrupt payload: proto:`,
			wantDead: `dead-lettered: decode recipes event "recipes.recipe.updated": corrupt payload: proto:`,
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			var out bytes.Buffer
			q := &fakeQueries{row: c.row}
			relay := New(fakeTx{q: q}, &fakePublisher{err: c.publishErr}, textLog(&out))
			worked, err := relay.ProcessOne(context.Background())
			if !worked || err != nil {
				t.Fatalf("ProcessOne() = (%t, %v), want (true, nil)", worked, err)
			}
			if !strings.HasPrefix(out.String(), c.wantLog) || strings.Count(out.String(), "\n") != 1 {
				t.Fatalf("log = %q, want one line starting %q", out.String(), c.wantLog)
			}
			switch {
			case c.wantFailed != "":
				if q.failure == nil || !strings.HasPrefix(q.failure.LastError, c.wantFailed) || q.failure.ID != c.row.ID {
					t.Fatalf("failure = %+v, want last_error starting %q", q.failure, c.wantFailed)
				}
			case c.wantDead != "":
				if q.deadLettered == nil || !strings.HasPrefix(q.deadLettered.LastError, c.wantDead) || q.deadLettered.ID != c.row.ID {
					t.Fatalf("dead letter = %+v, want last_error starting %q", q.deadLettered, c.wantDead)
				}
			}
		})
	}
}

func TestRelayWrapsStoreErrors(t *testing.T) {
	ok, err := protojson.Marshal(&recipesv1.RecipeUpdatedEvent{RecipeId: "r"})
	if err != nil {
		t.Fatal(err)
	}
	storeErr := errors.New("write failed")
	cases := []struct {
		name       string
		q          *fakeQueries
		publishErr error
		worked     bool
		want       string
	}{
		{"claim", &fakeQueries{claimErr: storeErr}, nil, false, "claim recipe event: write failed"},
		{"mark", &fakeQueries{row: textRow(events.SubjectRecipesRecipeUpdated, string(ok), 0), markErr: storeErr}, nil, true,
			"mark recipe event published: write failed"},
		{"record failure", &fakeQueries{row: textRow(events.SubjectRecipesRecipeUpdated, string(ok), 0), failureErr: storeErr},
			errors.New("broker unavailable"), true, "record recipe event failure after broker unavailable: write failed"},
		{"dead letter", &fakeQueries{row: textRow(events.SubjectRecipesRecipeUpdated, `{`, MaxPoisonAttempts-1), deadLetterErr: storeErr}, nil, true,
			"dead-letter recipe event: write failed"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			relay := New(fakeTx{q: c.q}, &fakePublisher{err: c.publishErr}, slog.New(slog.DiscardHandler))
			worked, err := relay.ProcessOne(context.Background())
			if worked != c.worked || err == nil || err.Error() != c.want || !errors.Is(err, storeErr) {
				t.Fatalf("ProcessOne() = (%t, %v), want (%t, %q)", worked, err, c.worked, c.want)
			}
		})
	}
}

func TestRelayRunLogsAFailedPass(t *testing.T) {
	var out bytes.Buffer
	relay := New(fakeTx{q: &fakeQueries{claimErr: errors.New("boom")}}, &fakePublisher{}, textLog(&out))
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	relay.Run(ctx)
	want := `level=ERROR msg="recipes outbox relay failed" error="claim recipe event: boom"` + "\n"
	if out.String() != want {
		t.Fatalf("log = %q, want %q", out.String(), want)
	}
}
