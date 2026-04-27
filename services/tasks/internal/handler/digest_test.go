package handler

import (
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgtype"

	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
)

func TestGetDigestUsesFamilyLocalDateAndDeduplicatesPerUser(t *testing.T) {
	h, store, _ := newTestHandler(t)
	settings := store.settings[testFamily]
	settings.Timezone = "America/Los_Angeles"
	store.settings[testFamily] = settings
	h.now = func() time.Time { return time.Date(2026, 8, 30, 6, 30, 0, 0, time.UTC) }

	task := seedTask(store, "Local today", sergiy)
	task.DueOn = pgtype.Date{Time: time.Date(2026, 8, 29, 0, 0, 0, 0, time.UTC), Valid: true}
	store.tasks[id(task.ID)] = task
	otherTask := seedTask(store, "Other user's local today", olena)
	otherTask.DueOn = task.DueOn
	store.tasks[id(otherTask.ID)] = otherTask

	request := connect.NewRequest(&tasksv1.GetDigestRequest{})
	resp, err := h.GetDigest(ctxOf(sergiy), request)
	if err != nil {
		t.Fatalf("GetDigest: %v", err)
	}
	if resp.Msg.Date != "2026-08-29" {
		t.Errorf("date = %q, want family local date 2026-08-29", resp.Msg.Date)
	}
	if len(resp.Msg.Today) != 1 || resp.Msg.Today[0].Id != id(task.ID) {
		t.Errorf("today tasks = %v, want local-date task %s", resp.Msg.Today, id(task.ID))
	}
	if !resp.Msg.Due {
		t.Error("digest due at 23:30 local time, want true")
	}

	if _, err := h.MarkDigestSent(ctxOf(sergiy), connect.NewRequest(&tasksv1.MarkDigestSentRequest{Date: "2026-08-29"})); err != nil {
		t.Fatalf("MarkDigestSent for caller: %v", err)
	}
	resp, err = h.GetDigest(ctxOf(sergiy), request)
	if err != nil {
		t.Fatalf("GetDigest after mark: %v", err)
	}
	if resp.Msg.Due {
		t.Fatal("digest remained due after marking the caller's local date sent")
	}
	other, err := h.GetDigest(ctxOf(olena), request)
	if err != nil {
		t.Fatalf("GetDigest for another user: %v", err)
	}
	if !other.Msg.Due {
		t.Fatal("marking one user's digest suppressed another user's digest")
	}
	if len(store.digestSends) != 1 {
		t.Fatalf("digest sends = %d, want one user-local send record", len(store.digestSends))
	}
}
