package handler_test

import (
	"context"
	"os"
	"testing"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/protobuf/proto"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/rpc"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	notificationsv1 "github.com/nnc/family-manager/sdk/go/notifications/v1"
	"github.com/nnc/family-manager/services/notifications/db"
	dbfs "github.com/nnc/family-manager/services/notifications/internal/db"
	"github.com/nnc/family-manager/services/notifications/internal/expo"
	"github.com/nnc/family-manager/services/notifications/internal/handler"
	"github.com/nnc/family-manager/services/notifications/internal/notify"
	"github.com/nnc/family-manager/services/notifications/internal/store"
)

type nobodyElse struct{ family string }

func (n nobodyElse) FamilyOf(context.Context, string) (string, error) { return n.family, nil }

type silentSender struct{}

func (silentSender) Send(context.Context, []expo.Message) ([]expo.Ticket, error) { return nil, nil }

func (silentSender) Receipts(context.Context, []string) (map[string]expo.Receipt, error) {
	return map[string]expo.Receipt{}, nil
}

func TestRemovedMemberCannotRegisterAgainstPostgres(t *testing.T) {
	url := os.Getenv("NOTIFICATIONS_TEST_DATABASE_URL")
	if url == "" {
		if os.Getenv("REQUIRE_INTEGRATION") != "" {
			t.Fatal("NOTIFICATIONS_TEST_DATABASE_URL not set")
		}
		t.Skip("NOTIFICATIONS_TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if _, err := database.Migrate(ctx, pool, dbfs.Migrations, dbfs.MigrationsDir); err != nil {
		t.Fatal(err)
	}
	var family, user, suffix string
	if err := pool.QueryRow(ctx,
		"SELECT gen_random_uuid()::text, gen_random_uuid()::text, md5(random()::text)").Scan(&family, &user, &suffix); err != nil {
		t.Fatal(err)
	}

	st := store.New(pool)
	h := handler.New(handler.Options{Queries: st.Queries(), Tx: st})
	notifier := notify.New(notify.Options{Queries: st.Queries(), Sender: silentSender{}, Families: nobodyElse{family}})
	event := func(subject events.Subject, revision int64) {
		t.Helper()
		var msg proto.Message = &familyv1.MemberJoinedEvent{FamilyId: family, UserId: user, Revision: revision}
		if subject == events.SubjectFamilyMemberRemoved {
			msg = &familyv1.MemberRemovedEvent{FamilyId: family, UserId: user, Revision: revision}
		}
		payload, err := proto.Marshal(msg)
		if err != nil {
			t.Fatal(err)
		}
		if err := notifier.Handle(ctx, subject, payload); err != nil {
			t.Fatalf("%s %d: %v", subject, revision, err)
		}
	}
	token := "ExponentPushToken[" + suffix + "]"
	registerAs := func(generation int64) error {
		ctx := fmauth.WithClaims(ctx, &fmauth.Claims{UserID: user, FamilyID: family, MembershipGeneration: generation})
		_, err := h.RegisterPushToken(ctx, connect.NewRequest(&notificationsv1.RegisterPushTokenRequest{
			Token: token, Platform: notificationsv1.Platform_PLATFORM_ANDROID,
			App: notificationsv1.App_APP_RECIPES, DeviceId: "dev-" + suffix,
		}))
		return err
	}
	wantStale := func(err error) {
		t.Helper()
		reason, _, _ := rpc.ReasonOf(err)
		if connect.CodeOf(err) != connect.CodeFailedPrecondition || reason != rpc.ReasonMembershipStale {
			t.Fatalf("err = %v, want failed_precondition membership_stale", err)
		}
	}
	boundFamily := func() string {
		t.Helper()
		var bound *string
		if err := pool.QueryRow(ctx, "SELECT family_id::text FROM push_tokens WHERE token = $1", token).Scan(&bound); err != nil {
			t.Fatal(err)
		}
		if bound == nil {
			return ""
		}
		return *bound
	}

	if err := registerAs(3); err != nil {
		t.Fatalf("no revision row yet: %v", err)
	}
	event(events.SubjectFamilyMemberRemoved, 4)
	if got := boundFamily(); got != "" {
		t.Fatalf("the removal left the device bound to %s", got)
	}
	wantStale(registerAs(3))
	if got := boundFamily(); got != "" {
		t.Fatalf("the old token bound the device to %s again", got)
	}
	if _, err := st.Queries().UpsertPushToken(ctx, db.UpsertPushTokenParams{
		Token: token, UserID: pgconv.MustUUID(user), FamilyID: pgconv.MustUUID(family),
		MembershipGeneration: 3, Platform: "android", App: "recipes", DeviceID: "dev-" + suffix,
	}); err != nil {
		t.Fatal(err)
	}
	if got := boundFamily(); got != "" {
		t.Fatalf("a write that passed the check before the removal bound the device to %s", got)
	}

	event(events.SubjectFamilyMemberJoined, 3)
	wantStale(registerAs(3))

	if err := registerAs(5); err != nil {
		t.Fatalf("token minted after rejoining: %v", err)
	}
	event(events.SubjectFamilyMemberJoined, 5)
	event(events.SubjectFamilyMemberRemoved, 2)
	if err := registerAs(5); err != nil {
		t.Fatalf("a late removal ended a newer membership: %v", err)
	}
	if got := boundFamily(); got != family {
		t.Fatalf("bound family = %q, want %s", got, family)
	}
}
