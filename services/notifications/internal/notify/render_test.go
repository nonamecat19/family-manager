package notify

import (
	"context"
	"errors"
	"testing"
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/nnc/family-manager/libs/go/events"
	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/notifications/internal/expo"
	familyclient "github.com/nnc/family-manager/services/notifications/internal/family"
)

type fakeSettings struct {
	of    map[string]familyclient.Settings
	calls map[string]int
}

func (f *fakeSettings) SettingsOf(_ context.Context, userID string) (familyclient.Settings, error) {
	f.calls[userID]++
	settings, ok := f.of[userID]
	if !ok {
		return familyclient.Settings{}, errors.New("family is down")
	}
	return settings, nil
}

func TestEachRecipientGetsTheirOwnLanguageAndTimeZone(t *testing.T) {
	f := newFixture()
	f.member(alice, family, "tasks")
	f.member(bob, family, "tasks")
	f.member(carol, family, "tasks")
	settings := &fakeSettings{
		calls: map[string]int{},
		of: map[string]familyclient.Settings{
			alice: {Locale: "en", Timezone: "Europe/London"},
			bob:   {Locale: "uk"},
		},
	}
	f.n.settings = settings

	err := f.handle(t, events.SubjectTasksTaskDue, &tasksv1.TaskDueEvent{
		FamilyId: family, TaskId: "task-1", Title: "Wash dishes",
		AssigneeUserIds: []string{alice, bob, carol},
		DueAt:           timestamppb.New(time.Date(2026, time.December, 7, 12, 5, 0, 0, time.UTC)),
	})
	if err != nil {
		t.Fatalf("Handle: %v", err)
	}

	byToken := map[string]expo.Message{}
	for _, m := range f.sender.sent() {
		byToken[m.To] = m
	}
	for user, want := range map[string][2]string{
		alice: {"Task due", "Wash dishes is due 7 December at 12:05."},
		bob:   {"Термін завдання", "Wash dishes: термін — 7 грудня о 14:05."},
		carol: {"Термін завдання", "Wash dishes: термін — 7 грудня о 14:05."},
	} {
		got := byToken[token(user, "tasks", "phone")]
		if got.Title != want[0] || got.Body != want[1] {
			t.Errorf("%s got %q / %q, want %q / %q", user, got.Title, got.Body, want[0], want[1])
		}
	}
	for user, calls := range settings.calls {
		if calls != 1 {
			t.Errorf("settings of %s read %d times, want once", user, calls)
		}
	}
}

func TestUnknownTimeZoneFallsBackToKyiv(t *testing.T) {
	for _, name := range []string{"", "Local", "Mars/Olympus"} {
		if got := zoneOf(name).String(); got != defaultTimezone {
			t.Errorf("zoneOf(%q) = %s, want %s", name, got, defaultTimezone)
		}
	}
}
