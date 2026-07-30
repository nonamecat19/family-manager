package handler

import (
	"context"
	"testing"
	"time"

	"connectrpc.com/connect"
	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	capturev1 "github.com/nnc/family-manager/sdk/go/capture/v1"
	"github.com/nnc/family-manager/services/capture/db"
)

const testFamilyID = "11111111-1111-4111-8111-111111111111"
const testMemberAID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const testMemberBID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"

func settingsContext(userID string) context.Context {
	return fmauth.WithClaims(context.Background(), &fmauth.Claims{UserID: userID, FamilyID: testFamilyID})
}

func TestSetCaptureSettingsRejectsStaleMembershipGeneration(t *testing.T) {
	store := newFakeQuerier()
	familyUUID := pgconv.MustUUID(testFamilyID)
	userUUID := pgconv.MustUUID(testMemberAID)
	store.memberships[settingsKey(familyUUID, userUUID)] = db.LockCaptureMembershipRow{MembershipGeneration: 4, Active: true}
	h := New(Options{Queries: store})
	ctx := fmauth.WithClaims(context.Background(), &fmauth.Claims{UserID: testMemberAID, FamilyID: testFamilyID, MembershipGeneration: 3})
	_, err := h.SetCaptureSettings(ctx, connect.NewRequest(&capturev1.SetCaptureSettingsRequest{Enabled: true}))
	if connect.CodeOf(err) != connect.CodePermissionDenied {
		t.Fatalf("SetCaptureSettings stale generation error = %v", err)
	}
	if len(store.settings) != 0 {
		t.Fatalf("stale generation wrote settings: %+v", store.settings)
	}
}

func TestCaptureSettingsAreScopedToMember(t *testing.T) {
	store := newFakeQuerier()
	now := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	h := New(Options{Queries: store, Now: func() time.Time { return now }})
	_, err := h.SetCaptureSettings(settingsContext(testMemberAID), connect.NewRequest(&capturev1.SetCaptureSettingsRequest{
		Enabled: true, AllowedPackages: []string{"com.bank.mobile"},
	}))
	if err != nil {
		t.Fatalf("SetCaptureSettings member A: %v", err)
	}

	a, err := h.GetCaptureSettings(settingsContext(testMemberAID), connect.NewRequest(&capturev1.GetCaptureSettingsRequest{}))
	if err != nil {
		t.Fatalf("GetCaptureSettings member A: %v", err)
	}
	if !a.Msg.Settings.Enabled || len(a.Msg.Settings.AllowedPackages) != 1 || a.Msg.Settings.AllowedPackages[0] != "com.bank.mobile" {
		t.Fatalf("member A settings = %+v", a.Msg.Settings)
	}

	b, err := h.GetCaptureSettings(settingsContext(testMemberBID), connect.NewRequest(&capturev1.GetCaptureSettingsRequest{}))
	if err != nil {
		t.Fatalf("GetCaptureSettings member B: %v", err)
	}
	if b.Msg.Settings.Enabled || len(b.Msg.Settings.AllowedPackages) != 0 {
		t.Fatalf("member B received another member's settings: %+v", b.Msg.Settings)
	}
}

func TestSetCaptureSettingsReplacesSettings(t *testing.T) {
	store := newFakeQuerier()
	h := New(Options{Queries: store})
	for _, input := range []*capturev1.SetCaptureSettingsRequest{
		{Enabled: true, AllowedPackages: []string{"com.bank.mobile"}},
		{Enabled: false, AllowedPackages: []string{"org.example.app"}},
	} {
		if _, err := h.SetCaptureSettings(settingsContext(testMemberAID), connect.NewRequest(input)); err != nil {
			t.Fatalf("SetCaptureSettings: %v", err)
		}
	}
	got, err := h.GetCaptureSettings(settingsContext(testMemberAID), connect.NewRequest(&capturev1.GetCaptureSettingsRequest{}))
	if err != nil {
		t.Fatalf("GetCaptureSettings: %v", err)
	}
	if got.Msg.Settings.Enabled || len(got.Msg.Settings.AllowedPackages) != 1 || got.Msg.Settings.AllowedPackages[0] != "org.example.app" {
		t.Fatalf("settings were not replaced: %+v", got.Msg.Settings)
	}
}

func TestCaptureSettingsConfiguredDistinguishesUnsetFromSavedEmpty(t *testing.T) {
	h := New(Options{Queries: newFakeQuerier()})

	unconfigured, err := h.GetCaptureSettings(settingsContext(testMemberAID), connect.NewRequest(&capturev1.GetCaptureSettingsRequest{}))
	if err != nil {
		t.Fatalf("GetCaptureSettings before save: %v", err)
	}
	if unconfigured.Msg.Settings.GetConfigured() {
		t.Fatal("settings should be unconfigured before the first save")
	}

	saved, err := h.SetCaptureSettings(settingsContext(testMemberAID), connect.NewRequest(&capturev1.SetCaptureSettingsRequest{
		Enabled: false,
	}))
	if err != nil {
		t.Fatalf("SetCaptureSettings with empty allow-list: %v", err)
	}
	if !saved.Msg.Settings.GetConfigured() || len(saved.Msg.Settings.GetAllowedPackages()) != 0 {
		t.Fatalf("saved settings = %+v, want configured with an empty allow-list", saved.Msg.Settings)
	}

	configured, err := h.GetCaptureSettings(settingsContext(testMemberAID), connect.NewRequest(&capturev1.GetCaptureSettingsRequest{}))
	if err != nil {
		t.Fatalf("GetCaptureSettings after save: %v", err)
	}
	if !configured.Msg.Settings.GetConfigured() || len(configured.Msg.Settings.GetAllowedPackages()) != 0 {
		t.Fatalf("persisted settings = %+v, want configured with an empty allow-list", configured.Msg.Settings)
	}
}

func TestSetCaptureSettingsRejectsInvalidPackages(t *testing.T) {
	h := New(Options{Queries: newFakeQuerier()})
	tests := []struct {
		name     string
		packages []string
	}{
		{name: "missing segment", packages: []string{"android"}},
		{name: "invalid character", packages: []string{"com.example-app"}},
		{name: "too many packages", packages: make([]string, 65)},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := h.SetCaptureSettings(settingsContext(testMemberAID), connect.NewRequest(&capturev1.SetCaptureSettingsRequest{AllowedPackages: tt.packages}))
			if connect.CodeOf(err) != connect.CodeInvalidArgument {
				t.Fatalf("error code = %v, want %v (err %v)", connect.CodeOf(err), connect.CodeInvalidArgument, err)
			}
		})
	}
}

func TestGetCaptureSettingsRequiresCallerMembership(t *testing.T) {
	h := New(Options{Queries: newFakeQuerier()})
	for _, ctx := range []context.Context{
		context.Background(),
		fmauth.WithClaims(context.Background(), &fmauth.Claims{UserID: testMemberAID}),
		fmauth.WithClaims(context.Background(), &fmauth.Claims{FamilyID: testFamilyID}),
	} {
		_, err := h.GetCaptureSettings(ctx, connect.NewRequest(&capturev1.GetCaptureSettingsRequest{}))
		if err == nil {
			t.Fatal("expected caller without complete membership to be rejected")
		}
	}
}
