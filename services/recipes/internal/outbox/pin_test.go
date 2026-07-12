package outbox

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/database/pgtest"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/rpc"
	recipesv1 "github.com/nnc/family-manager/sdk/go/recipes/v1"
	dbfs "github.com/nnc/family-manager/services/recipes/internal/db"
	"github.com/nnc/family-manager/services/recipes/internal/store"
)

const pinTraceParent = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"

func pinPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	admin := pgtest.URL(t, "RECIPES_TEST_DATABASE_URL")
	ctx := context.Background()
	adminPool, err := database.Connect(ctx, database.Config{URL: admin})
	if err != nil {
		t.Fatal(err)
	}
	name := fmt.Sprintf("recipes_outbox_pin_%d", time.Now().UnixNano())
	if _, err := adminPool.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		adminPool.Close()
		t.Fatalf("create scratch database (the role needs CREATEDB): %v", err)
	}
	t.Cleanup(func() {
		if _, err := adminPool.Exec(ctx, "DROP DATABASE "+name+" WITH (FORCE)"); err != nil {
			t.Errorf("drop scratch database: %v", err)
		}
		adminPool.Close()
	})
	u, err := url.Parse(admin)
	if err != nil {
		t.Fatal(err)
	}
	u.Path = "/" + name
	pool, err := database.Connect(ctx, database.Config{URL: u.String()})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if _, err := database.Migrate(ctx, pool, dbfs.Migrations, dbfs.MigrationsDir); err != nil {
		t.Fatal(err)
	}
	return pool
}

type pinPublished struct {
	subject     events.Subject
	id          string
	msg         proto.Message
	traceParent string
}

type pinPublisher struct {
	err error
	got []pinPublished
}

func (p *pinPublisher) PublishWithID(ctx context.Context, subject events.Subject, id string, msg proto.Message) error {
	tp := ""
	if v := events.TraceParent(ctx); v != nil {
		tp = *v
	}
	p.got = append(p.got, pinPublished{subject: subject, id: id, msg: msg, traceParent: tp})
	return p.err
}

func pinRelay(pool *pgxpool.Pool, bus Publisher) *Relay {
	return New(store.New(pool), bus, slog.New(slog.DiscardHandler))
}

func pinInsert(t *testing.T, pool *pgxpool.Pool, family, subject, payload string, attempts int) string {
	t.Helper()
	tp := pinTraceParent
	var id string
	if err := pool.QueryRow(context.Background(), `
		INSERT INTO recipe_event_outbox (family_id, subject, payload, attempts, trace_parent)
		VALUES (COALESCE(NULLIF($1, '')::uuid, gen_random_uuid()), $2, $3::jsonb, $4, $5) RETURNING id::text`,
		family, subject, payload, attempts, &tp).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

type pinState struct {
	attempts  int
	lastError string
	published bool
	delay     float64
}

func pinRead(t *testing.T, pool *pgxpool.Pool, id string) pinState {
	t.Helper()
	var s pinState
	if err := pool.QueryRow(context.Background(), `
		SELECT attempts, last_error, published_at IS NOT NULL, EXTRACT(EPOCH FROM available_at - NOW())::float8
		FROM recipe_event_outbox WHERE id = $1`, id).Scan(&s.attempts, &s.lastError, &s.published, &s.delay); err != nil {
		t.Fatal(err)
	}
	return s
}

func pinSettle(t *testing.T, pool *pgxpool.Pool, id string) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), "UPDATE recipe_event_outbox SET published_at = NOW() WHERE id = $1", id); err != nil {
		t.Fatal(err)
	}
}

func pinJSON(t *testing.T, msg proto.Message) string {
	t.Helper()
	b, err := protojson.Marshal(msg)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func pinWorkerItems(t *testing.T, result string) float64 {
	t.Helper()
	rec := httptest.NewRecorder()
	rpc.MetricsHandler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, rpc.MetricsPath, nil))
	prefix := `worker_items_total{result="` + result + `",worker="recipes_outbox"} `
	scanner := bufio.NewScanner(rec.Body)
	for scanner.Scan() {
		if value, ok := strings.CutPrefix(scanner.Text(), prefix); ok {
			f, err := strconv.ParseFloat(value, 64)
			if err != nil {
				t.Fatal(err)
			}
			return f
		}
	}
	return 0
}

func pinProcess(t *testing.T, relay *Relay) (bool, error) {
	t.Helper()
	return relay.ProcessOne(context.Background())
}

func TestPinRelayPublishesWithTheRowIDAndTraceParentAgainstPostgres(t *testing.T) {
	pool := pinPool(t)
	event := &recipesv1.RecipeCreatedEvent{RecipeId: "recipe-1", FamilyId: "family-1"}
	id := pinInsert(t, pool, "", "recipes.recipe.created", pinJSON(t, event), 2)
	bus := &pinPublisher{}
	okBefore := pinWorkerItems(t, "ok")

	worked, err := pinProcess(t, pinRelay(pool, bus))
	if !worked || err != nil {
		t.Fatalf("ProcessOne = %v, %v", worked, err)
	}
	if len(bus.got) != 1 || bus.got[0].id != id || bus.got[0].subject != events.SubjectRecipesRecipeCreated ||
		bus.got[0].traceParent != pinTraceParent || !proto.Equal(bus.got[0].msg, event) {
		t.Fatalf("published = %+v", bus.got)
	}
	if s := pinRead(t, pool, id); !s.published || s.attempts != 2 || s.lastError != "" {
		t.Fatalf("row = %+v", s)
	}
	if got := pinWorkerItems(t, "ok") - okBefore; got != 1 {
		t.Fatalf("worker_items_total{result=ok,worker=recipes_outbox} grew by %v, want 1", got)
	}
	worked, err = pinProcess(t, pinRelay(pool, bus))
	if worked || err != nil {
		t.Fatalf("ProcessOne with nothing pending = %v, %v", worked, err)
	}
}

func TestPinRelayRetryLadderAgainstPostgres(t *testing.T) {
	pool := pinPool(t)
	payload := pinJSON(t, &recipesv1.RecipeUpdatedEvent{RecipeId: "recipe-1"})
	for attempts := 0; attempts <= 13; attempts++ {
		want := math.Min(3600, math.Pow(2, math.Min(float64(attempts), 12)))
		id := pinInsert(t, pool, "", "recipes.recipe.updated", payload, attempts)
		errorBefore := pinWorkerItems(t, "error")
		worked, err := pinProcess(t, pinRelay(pool, &pinPublisher{err: errors.New("nats: timeout")}))
		if !worked || err != nil {
			t.Fatalf("attempts %d: ProcessOne = %v, %v", attempts, worked, err)
		}
		s := pinRead(t, pool, id)
		if s.published || s.attempts != attempts+1 || s.lastError != "nats: timeout" {
			t.Fatalf("attempts %d: row = %+v", attempts, s)
		}
		if s.delay > want || s.delay < want-0.5 {
			t.Errorf("attempts %d: available in %.3fs, want %.0fs", attempts, s.delay, want)
		}
		if got := pinWorkerItems(t, "error") - errorBefore; got != 1 {
			t.Fatalf("attempts %d: worker_items_total{result=error} grew by %v, want 1", attempts, got)
		}
		pinSettle(t, pool, id)
	}
}

func TestPinRelayDeadLettersACorruptPayloadExactlyAtMaxPoisonAttemptsAgainstPostgres(t *testing.T) {
	if MaxPoisonAttempts != 5 {
		t.Fatalf("MaxPoisonAttempts = %d, want 5", MaxPoisonAttempts)
	}
	pool := pinPool(t)
	corrupt := `{"recipeId": 5}`
	prefix := `decode recipes event "recipes.recipe.created": corrupt payload: `
	for attempts := 0; attempts < 4; attempts++ {
		id := pinInsert(t, pool, "", "recipes.recipe.created", corrupt, attempts)
		bus := &pinPublisher{}
		if worked, err := pinProcess(t, pinRelay(pool, bus)); !worked || err != nil {
			t.Fatalf("attempts %d: ProcessOne = %v, %v", attempts, worked, err)
		}
		s := pinRead(t, pool, id)
		if s.published || s.attempts != attempts+1 || !strings.HasPrefix(s.lastError, prefix) || len(bus.got) != 0 {
			t.Fatalf("attempts %d: row = %+v published = %d", attempts, s, len(bus.got))
		}
		pinSettle(t, pool, id)
	}
	for _, attempts := range []int{4, 9} {
		id := pinInsert(t, pool, "", "recipes.recipe.created", corrupt, attempts)
		bus := &pinPublisher{}
		if worked, err := pinProcess(t, pinRelay(pool, bus)); !worked || err != nil {
			t.Fatalf("attempts %d: ProcessOne = %v, %v", attempts, worked, err)
		}
		s := pinRead(t, pool, id)
		if !s.published || s.attempts != attempts+1 || !strings.HasPrefix(s.lastError, "dead-lettered: "+prefix) || len(bus.got) != 0 {
			t.Fatalf("attempts %d: row = %+v published = %d", attempts, s, len(bus.got))
		}
	}
}

func TestPinRelayNeverDeadLettersUnknownFieldsOrSubjectsAgainstPostgres(t *testing.T) {
	pool := pinPool(t)
	for _, attempts := range []int{0, 4, 50} {
		id := pinInsert(t, pool, "", "recipes.recipe.created", `{"recipeId":"recipe-1","fieldFromANewerBuild":true}`, attempts)
		if worked, err := pinProcess(t, pinRelay(pool, &pinPublisher{})); !worked || err != nil {
			t.Fatalf("attempts %d: ProcessOne = %v, %v", attempts, worked, err)
		}
		s := pinRead(t, pool, id)
		if s.published || s.attempts != attempts+1 ||
			!strings.HasPrefix(s.lastError, `decode recipes event "recipes.recipe.created": `) || strings.Contains(s.lastError, "corrupt payload") {
			t.Fatalf("unknown field, attempts %d: row = %+v", attempts, s)
		}
		pinSettle(t, pool, id)

		id = pinInsert(t, pool, "", "recipes.recipe.archived", `{}`, attempts)
		if worked, err := pinProcess(t, pinRelay(pool, &pinPublisher{})); !worked || err != nil {
			t.Fatalf("attempts %d: ProcessOne = %v, %v", attempts, worked, err)
		}
		s = pinRead(t, pool, id)
		if s.published || s.attempts != attempts+1 || s.lastError != `unknown recipes event subject "recipes.recipe.archived"` {
			t.Fatalf("unknown subject, attempts %d: row = %+v", attempts, s)
		}
		pinSettle(t, pool, id)
	}
}

func TestPinRelayAckFailureKeepsTheRowPendingAgainstPostgres(t *testing.T) {
	pool := pinPool(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `
		CREATE FUNCTION pin_fail_ack() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN
			IF NEW.published_at IS NOT NULL AND NEW.last_error = '' THEN
				RAISE EXCEPTION 'pin ack failure';
			END IF;
			RETURN NEW;
		END $$;
		CREATE TRIGGER pin_fail_ack BEFORE UPDATE ON recipe_event_outbox
			FOR EACH ROW EXECUTE FUNCTION pin_fail_ack();`); err != nil {
		t.Fatal(err)
	}
	id := pinInsert(t, pool, "", "recipes.meal.planned", pinJSON(t, &recipesv1.MealPlannedEvent{RecipeId: "recipe-1"}), 1)
	bus := &pinPublisher{}
	worked, err := pinProcess(t, pinRelay(pool, bus))
	if !worked || err == nil || !strings.HasPrefix(err.Error(), "mark recipe event published: ") {
		t.Fatalf("ProcessOne = %v, %v", worked, err)
	}
	if len(bus.got) != 1 || bus.got[0].id != id {
		t.Fatalf("published = %+v", bus.got)
	}
	if s := pinRead(t, pool, id); s.published || s.attempts != 1 || s.lastError != "" || s.delay > 0 {
		t.Fatalf("row after an ack failure = %+v, want it pending and unchanged", s)
	}
}

func TestPinRelayDrainPublishesEveryPendingRowInOrderAgainstPostgres(t *testing.T) {
	pool := pinPool(t)
	family := "00000000-0000-4000-8000-00000000d1a1"
	var ids []string
	for _, recipe := range []string{"a", "b", "c"} {
		ids = append(ids, pinInsert(t, pool, family, "recipes.recipe.deleted",
			pinJSON(t, &recipesv1.RecipeDeletedEvent{RecipeId: recipe}), 0))
	}
	bus := &pinPublisher{}
	if err := pinRelay(pool, bus).Drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(bus.got) != 3 {
		t.Fatalf("published %d, want 3", len(bus.got))
	}
	for i, id := range ids {
		if bus.got[i].id != id {
			t.Fatalf("publish %d = %s, want %s in sequence order", i, bus.got[i].id, id)
		}
	}

	failing := &pinPublisher{err: errors.New("nats: timeout")}
	id := pinInsert(t, pool, "", "recipes.recipe.deleted", `{}`, 0)
	if err := pinRelay(pool, failing).Drain(context.Background()); err != nil {
		t.Fatalf("Drain with a failing bus = %v, want nil once nothing is due", err)
	}
	if len(failing.got) != 1 || pinRead(t, pool, id).attempts != 1 {
		t.Fatalf("Drain with a failing bus published %d times", len(failing.got))
	}

	canceled, cancel := context.WithCancel(context.Background())
	cancel()
	if err := pinRelay(pool, bus).Drain(canceled); err == nil {
		t.Fatal("Drain with a canceled context returned nil")
	}
}

func TestPinRelayConstants(t *testing.T) {
	if MaxPoisonAttempts != 5 || rpc.WorkerRecipesOutbox != "recipes_outbox" {
		t.Fatalf("MaxPoisonAttempts = %d, worker = %q", MaxPoisonAttempts, rpc.WorkerRecipesOutbox)
	}
}

func TestPinRelaySubjectsMapToTheirMessagesAgainstPostgres(t *testing.T) {
	pool := pinPool(t)
	cases := map[string]proto.Message{
		"recipes.recipe.created": &recipesv1.RecipeCreatedEvent{},
		"recipes.recipe.updated": &recipesv1.RecipeUpdatedEvent{},
		"recipes.recipe.deleted": &recipesv1.RecipeDeletedEvent{},
		"recipes.meal.planned":   &recipesv1.MealPlannedEvent{},
	}
	for subject, event := range cases {
		pinInsert(t, pool, "", subject, `{}`, 0)
		bus := &pinPublisher{}
		if worked, err := pinProcess(t, pinRelay(pool, bus)); !worked || err != nil {
			t.Fatalf("%s: ProcessOne = %v, %v", subject, worked, err)
		}
		if len(bus.got) != 1 || string(bus.got[0].subject) != subject {
			t.Fatalf("%s: published = %+v", subject, bus.got)
		}
		if got, want := proto.MessageName(bus.got[0].msg), proto.MessageName(event); got != want {
			t.Fatalf("%s decoded as %s, want %s", subject, got, want)
		}
	}
}
