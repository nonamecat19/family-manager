package handler

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"log/slog"
	"reflect"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/tasks/db"
	"github.com/nnc/family-manager/services/tasks/internal/crypto"
	"github.com/nnc/family-manager/services/tasks/internal/gcal"
)

type googleSyncStub struct {
	client    gcal.Client
	box       *crypto.Box
	calls     *[]string
	switchErr error
}

func (s *googleSyncStub) PushTask(context.Context, pgtype.UUID, pgtype.UUID) error { return nil }
func (s *googleSyncStub) PushBirthday(context.Context, pgtype.UUID, pgtype.UUID) error {
	return nil
}
func (s *googleSyncStub) MutateTask(_ context.Context, _, _ pgtype.UUID, write func() (bool, error)) error {
	_, err := write()
	return err
}
func (s *googleSyncStub) MutateBirthday(_ context.Context, _, _ pgtype.UUID, write func() error) error {
	return write()
}
func (s *googleSyncStub) GoogleClient() gcal.Client { return s.client }
func (s *googleSyncStub) Box() *crypto.Box          { return s.box }
func (s *googleSyncStub) SwitchCalendar(context.Context, pgtype.UUID, pgtype.UUID) error {
	if s.calls != nil {
		*s.calls = append(*s.calls, "switch")
	}
	return s.switchErr
}

type googleStore struct {
	*fakeStore
	conn          db.GoogleConnection
	connected     bool
	storedRefresh []byte
	storedEmail   string
	setCalendarID string
	callOrder     []string
	deleted       bool
	deletedLinks  bool
}

func (s *googleStore) InTx(_ context.Context, fn func(db.Querier) error) error { return fn(s) }

func newGoogleStore() *googleStore {
	return &googleStore{fakeStore: newFakeStore()}
}

func (s *googleStore) GetGoogleConnection(_ context.Context, arg db.GetGoogleConnectionParams) (db.GoogleConnection, error) {
	if !s.connected || !same(s.conn.FamilyID, arg.FamilyID) || !same(s.conn.UserID, arg.UserID) {
		return db.GoogleConnection{}, pgx.ErrNoRows
	}
	return s.conn, nil
}

func (s *googleStore) UpsertGoogleConnection(_ context.Context, arg db.UpsertGoogleConnectionParams) (db.GoogleConnection, error) {
	s.storedRefresh = append([]byte(nil), arg.RefreshToken...)
	s.storedEmail = arg.Email
	s.conn = db.GoogleConnection{
		FamilyID: arg.FamilyID, UserID: arg.UserID, Email: arg.Email,
		RefreshToken: append([]byte(nil), arg.RefreshToken...),
	}
	s.connected = true
	return s.conn, nil
}

func (s *googleStore) SetGoogleCalendar(_ context.Context, arg db.SetGoogleCalendarParams) (db.GoogleConnection, error) {
	s.callOrder = append(s.callOrder, "store")
	s.setCalendarID = arg.CalendarID
	s.conn.CalendarID = arg.CalendarID
	s.conn.CalendarName = arg.CalendarName
	return s.conn, nil
}

func (s *googleStore) DeleteGoogleConnection(_ context.Context, arg db.DeleteGoogleConnectionParams) (int64, error) {
	s.deleted = true
	s.connected = false
	return 1, nil
}

func (s *googleStore) DeleteCalendarLinksForUser(_ context.Context, _ db.DeleteCalendarLinksForUserParams) error {
	s.deletedLinks = true
	return nil
}

func configuredTestBox(t *testing.T) *crypto.Box {
	t.Helper()
	box, err := crypto.NewBox(base64.StdEncoding.EncodeToString([]byte(strings.Repeat("k", 32))))
	if err != nil {
		t.Fatal(err)
	}
	return box
}

func newGoogleTestHandler(t *testing.T, store *googleStore, calendar *googleSyncStub, log *slog.Logger) *Handler {
	t.Helper()
	seedHousehold(store.fakeStore)
	return New(Options{Queries: store, Tx: store, Calendar: calendar, Log: log, Now: func() time.Time { return testNow }})
}

func googleConnectMessage(err error) string {
	var connectErr *connect.Error
	if errors.As(err, &connectErr) {
		return connectErr.Message()
	}
	return err.Error()
}

func TestConnectGoogleWithoutOAuthConfigurationReturnsFailedPrecondition(t *testing.T) {
	store := newGoogleStore()
	h := newGoogleTestHandler(t, store, &googleSyncStub{}, nil)

	_, err := h.ConnectGoogle(ctxOf(sergiy), connect.NewRequest(&tasksv1.ConnectGoogleRequest{
		Code: "server-auth-code",
	}))
	if connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatalf("ConnectGoogle error code = %v, want FailedPrecondition: %v", connect.CodeOf(err), err)
	}
	if !strings.Contains(googleConnectMessage(err), "Google Calendar integration is not configured") {
		t.Fatalf("ConnectGoogle error = %q, want clear configuration message", googleConnectMessage(err))
	}
}

func TestConnectGoogleMapsOAuthErrorsWithoutLeakingProviderBody(t *testing.T) {
	for _, tc := range []struct {
		name string
		err  error
		code connect.Code
	}{
		{name: "insufficient scope", err: gcal.ErrInsufficientScope, code: connect.CodeFailedPrecondition},
		{name: "missing refresh", err: gcal.ErrMissingRefresh, code: connect.CodeFailedPrecondition},
		{name: "client configuration", err: gcal.ErrClientConfig, code: connect.CodeInternal},
	} {
		t.Run(tc.name, func(t *testing.T) {
			providerBody := "provider response: private-google-body"
			google := gcal.NewFake()
			google.FailNext = errors.Join(tc.err, errors.New(providerBody))
			var logs bytes.Buffer
			logger := slog.New(slog.NewTextHandler(&logs, nil))
			store := newGoogleStore()
			h := newGoogleTestHandler(t, store, &googleSyncStub{client: google, box: configuredTestBox(t)}, logger)

			_, err := h.ConnectGoogle(ctxOf(sergiy), connect.NewRequest(&tasksv1.ConnectGoogleRequest{
				Code: "server-auth-code",
			}))
			if connect.CodeOf(err) != tc.code {
				t.Fatalf("ConnectGoogle error code = %v, want %v: %v", connect.CodeOf(err), tc.code, err)
			}
			if strings.Contains(googleConnectMessage(err), providerBody) || strings.Contains(logs.String(), providerBody) {
				t.Fatalf("provider response leaked in error or log: error=%q log=%q", googleConnectMessage(err), logs.String())
			}
			if tc.code == connect.CodeFailedPrecondition && googleConnectMessage(err) == "" {
				t.Fatal("ConnectGoogle returned an empty FailedPrecondition message")
			}
		})
	}
}

func TestConnectGoogleSealsRefreshTokenAndStoresProviderEmail(t *testing.T) {
	box := configuredTestBox(t)
	google := gcal.NewFake()
	google.AddCode("server-auth-code", "", "sergiy@example.com")
	store := newGoogleStore()
	h := newGoogleTestHandler(t, store, &googleSyncStub{client: google, box: box}, nil)

	_, err := h.ConnectGoogle(ctxOf(sergiy), connect.NewRequest(&tasksv1.ConnectGoogleRequest{
		Code: "server-auth-code",
	}))
	if err != nil {
		t.Fatal(err)
	}
	if string(store.storedRefresh) == "refresh-server-auth-code" {
		t.Fatal("stored refresh token is plaintext")
	}
	opened, err := box.Open(store.storedRefresh, crypto.Owner(testFamily, sergiy))
	if err != nil {
		t.Fatalf("open stored refresh token: %v", err)
	}
	if opened != "refresh-server-auth-code" {
		t.Fatalf("opened refresh token = %q, want exchanged token", opened)
	}
	if store.storedEmail != "sergiy@example.com" {
		t.Fatalf("stored email = %q, want exchanged account email", store.storedEmail)
	}
}

func TestDisconnectGoogleRevokesThenDeletesConnectionAndLinks(t *testing.T) {
	box := configuredTestBox(t)
	google := gcal.NewFake()
	google.AddCode("connect", "", "sergiy@example.com")
	token, err := google.Exchange(context.Background(), "connect", "", "")
	if err != nil {
		t.Fatal(err)
	}
	sealed, err := box.Seal(token.RefreshToken, crypto.Owner(testFamily, sergiy))
	if err != nil {
		t.Fatal(err)
	}
	store := newGoogleStore()
	store.connected = true
	store.conn = db.GoogleConnection{
		FamilyID: pgconv.MustUUID(testFamily), UserID: pgconv.MustUUID(sergiy),
		Email: "sergiy@example.com", RefreshToken: sealed, CalendarID: "primary@example.com",
	}
	h := newGoogleTestHandler(t, store, &googleSyncStub{client: google, box: box}, nil)

	_, err = h.DisconnectGoogle(ctxOf(sergiy), connect.NewRequest(&tasksv1.DisconnectGoogleRequest{}))
	if err != nil {
		t.Fatal(err)
	}
	if len(google.Revoked()) != 1 {
		t.Fatalf("revoked tokens = %v, want one revoked grant", google.Revoked())
	}
	if !store.deleted || store.connected {
		t.Fatalf("connection delete state: deleted=%v connected=%v", store.deleted, store.connected)
	}
	if !store.deletedLinks {
		t.Fatal("disconnect did not delete the user's calendar links")
	}
}

func TestSetGoogleCalendarSwitchesBeforeStoringRealCalendarID(t *testing.T) {
	box := configuredTestBox(t)
	google := gcal.NewFake()
	google.AddCode("connect", "", "sergiy@example.com")
	token, err := google.Exchange(context.Background(), "connect", "", "")
	if err != nil {
		t.Fatal(err)
	}
	sealed, err := box.Seal(token.RefreshToken, crypto.Owner(testFamily, sergiy))
	if err != nil {
		t.Fatal(err)
	}
	google.AddCalendar(gcal.Calendar{ID: "team-calendar@group.calendar.google.com", Name: "Team"})
	store := newGoogleStore()
	store.connected = true
	store.conn = db.GoogleConnection{
		FamilyID: pgconv.MustUUID(testFamily), UserID: pgconv.MustUUID(sergiy), Email: "sergiy@example.com",
		RefreshToken: sealed, CalendarID: "old-calendar",
	}
	store.callOrder = []string{}
	calendar := &googleSyncStub{client: google, box: box, calls: &store.callOrder}
	h := newGoogleTestHandler(t, store, calendar, nil)
	calendar.calls = &store.callOrder

	_, err = h.SetGoogleCalendar(ctxOf(sergiy), connect.NewRequest(&tasksv1.SetGoogleCalendarRequest{CalendarId: "team-calendar@group.calendar.google.com"}))
	if err != nil {
		t.Fatal(err)
	}
	if store.setCalendarID != "team-calendar@group.calendar.google.com" {
		t.Fatalf("stored calendar ID = %q, want provider calendarList ID", store.setCalendarID)
	}
	if !reflect.DeepEqual(store.callOrder, []string{"switch", "store"}) {
		t.Fatalf("calendar switch/store order = %v, want [switch store]", store.callOrder)
	}
}

func TestSetGoogleCalendarRejectsUnlistedCalendarIDs(t *testing.T) {
	box := configuredTestBox(t)
	google := gcal.NewFake()
	google.AddCode("connect", "", "sergiy@example.com")
	token, err := google.Exchange(context.Background(), "connect", "", "")
	if err != nil {
		t.Fatal(err)
	}
	sealed, err := box.Seal(token.RefreshToken, crypto.Owner(testFamily, sergiy))
	if err != nil {
		t.Fatal(err)
	}
	store := newGoogleStore()
	store.connected = true
	store.conn = db.GoogleConnection{
		FamilyID: pgconv.MustUUID(testFamily), UserID: pgconv.MustUUID(sergiy),
		RefreshToken: sealed, CalendarID: "old-calendar",
	}
	calls := []string{}
	calendar := &googleSyncStub{client: google, box: box, calls: &calls}
	h := newGoogleTestHandler(t, store, calendar, nil)

	_, err = h.SetGoogleCalendar(ctxOf(sergiy), connect.NewRequest(&tasksv1.SetGoogleCalendarRequest{CalendarId: "primary"}))
	if connect.CodeOf(err) != connect.CodeNotFound {
		t.Fatalf("SetGoogleCalendar error code = %v, want NotFound: %v", connect.CodeOf(err), err)
	}
	if store.setCalendarID != "" || len(calls) != 0 {
		t.Fatalf("unlisted calendar was applied: stored=%q calls=%v", store.setCalendarID, calls)
	}
}

func TestListGoogleCalendarsRefreshDoesNotOverwriteStoredEmail(t *testing.T) {
	box := configuredTestBox(t)
	google := gcal.NewFake()
	google.AddCode("connect", "", "sergiy@example.com")
	token, err := google.Exchange(context.Background(), "connect", "", "")
	if err != nil {
		t.Fatal(err)
	}
	sealed, err := box.Seal(token.RefreshToken, crypto.Owner(testFamily, sergiy))
	if err != nil {
		t.Fatal(err)
	}
	store := newGoogleStore()
	store.connected = true
	store.conn = db.GoogleConnection{
		FamilyID: pgconv.MustUUID(testFamily), UserID: pgconv.MustUUID(sergiy),
		Email: "stored@example.com", RefreshToken: sealed,
	}
	h := newGoogleTestHandler(t, store, &googleSyncStub{client: google, box: box}, nil)

	_, err = h.ListGoogleCalendars(ctxOf(sergiy), connect.NewRequest(&tasksv1.ListGoogleCalendarsRequest{}))
	if err != nil {
		t.Fatal(err)
	}
	if store.conn.Email != "stored@example.com" {
		t.Fatalf("stored email after refresh = %q, want unchanged", store.conn.Email)
	}
}
