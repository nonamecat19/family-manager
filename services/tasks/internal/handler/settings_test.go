package handler

import (
	"testing"

	"connectrpc.com/connect"

	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
)

func TestGetFamilySettingsInitializesOnFirstRead(t *testing.T) {
	h, store, _ := newTestHandler(t)
	delete(store.settings, testFamily)

	resp, err := h.GetFamilySettings(ctxOf(sergiy), connect.NewRequest(&tasksv1.GetFamilySettingsRequest{
		DeviceTimezone: "Europe/Kyiv",
	}))
	if err != nil {
		t.Fatalf("GetFamilySettings: %v", err)
	}
	if resp.Msg.Settings.Timezone != "Europe/Kyiv" {
		t.Errorf("timezone = %q, want Europe/Kyiv", resp.Msg.Settings.Timezone)
	}
	if resp.Msg.Settings.DigestTime != "08:00" {
		t.Errorf("digest time = %q, want 08:00", resp.Msg.Settings.DigestTime)
	}
	row, ok := store.settings[testFamily]
	if !ok {
		t.Fatal("first read did not persist family settings")
	}
	if row.Timezone != "Europe/Kyiv" || row.DigestTime != "08:00" {
		t.Errorf("persisted settings = (%q, %q), want (Europe/Kyiv, 08:00)", row.Timezone, row.DigestTime)
	}
}

func TestGetFamilySettingsFirstReadWins(t *testing.T) {
	h, store, _ := newTestHandler(t)
	delete(store.settings, testFamily)

	first, err := h.GetFamilySettings(ctxOf(sergiy), connect.NewRequest(&tasksv1.GetFamilySettingsRequest{
		DeviceTimezone: "America/Los_Angeles",
	}))
	if err != nil {
		t.Fatalf("first GetFamilySettings: %v", err)
	}
	second, err := h.GetFamilySettings(ctxOf(sergiy), connect.NewRequest(&tasksv1.GetFamilySettingsRequest{
		DeviceTimezone: "Europe/Kyiv",
	}))
	if err != nil {
		t.Fatalf("second GetFamilySettings: %v", err)
	}
	if first.Msg.Settings.Timezone != "America/Los_Angeles" {
		t.Errorf("first timezone = %q, want America/Los_Angeles", first.Msg.Settings.Timezone)
	}
	if second.Msg.Settings.Timezone != "America/Los_Angeles" {
		t.Errorf("second timezone = %q, want first-read timezone America/Los_Angeles", second.Msg.Settings.Timezone)
	}
	if got := store.settings[testFamily].Timezone; got != "America/Los_Angeles" {
		t.Errorf("persisted timezone = %q, want America/Los_Angeles", got)
	}
}

func TestGetFamilySettingsDeviceTimezoneValidation(t *testing.T) {
	tests := []struct {
		name     string
		timezone string
		want     string
	}{
		{name: "valid IANA timezone", timezone: "Pacific/Auckland", want: "Pacific/Auckland"},
		{name: "invalid timezone defaults to UTC", timezone: "Not/A_Timezone", want: "UTC"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			h, store, _ := newTestHandler(t)
			delete(store.settings, testFamily)

			resp, err := h.GetFamilySettings(ctxOf(sergiy), connect.NewRequest(&tasksv1.GetFamilySettingsRequest{
				DeviceTimezone: tt.timezone,
			}))
			if err != nil {
				t.Fatalf("GetFamilySettings: %v", err)
			}
			if got := resp.Msg.Settings.Timezone; got != tt.want {
				t.Errorf("timezone = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestSetFamilySettingsRequiresIANATimezone(t *testing.T) {
	h, store, _ := newTestHandler(t)

	resp, err := h.SetFamilySettings(ctxOf(sergiy), connect.NewRequest(&tasksv1.SetFamilySettingsRequest{
		Timezone: strPtr("Asia/Tokyo"),
	}))
	if err != nil {
		t.Fatalf("SetFamilySettings valid timezone: %v", err)
	}
	if got := resp.Msg.Settings.Timezone; got != "Asia/Tokyo" {
		t.Errorf("timezone = %q, want Asia/Tokyo", got)
	}

	resp, err = h.SetFamilySettings(ctxOf(sergiy), connect.NewRequest(&tasksv1.SetFamilySettingsRequest{
		Timezone: strPtr("UTC+3"),
	}))
	if got := codeOf(t, err); got != connect.CodeInvalidArgument {
		t.Errorf("invalid timezone error code = %v, want %v", got, connect.CodeInvalidArgument)
	}
	if resp != nil {
		t.Errorf("invalid timezone response = %v, want nil", resp)
	}
	if got := store.settings[testFamily].Timezone; got != "Asia/Tokyo" {
		t.Errorf("timezone after invalid update = %q, want Asia/Tokyo", got)
	}
}
