package handler

import (
	"context"
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/tasks/db"
)

type reminderTxStore struct {
	*fakeStore
	snoozeInTx bool
	clearInTx  bool
	inTx       bool
}

func (s *reminderTxStore) InTx(ctx context.Context, fn func(q db.Querier) error) error {
	wasInTx := s.inTx
	s.inTx = true
	err := fn(s)
	s.inTx = wasInTx
	return err
}

func (s *reminderTxStore) SnoozeReminder(ctx context.Context, arg db.SnoozeReminderParams) (db.TaskReminder, error) {
	s.snoozeInTx = s.snoozeInTx || s.inTx
	return s.fakeStore.SnoozeReminder(ctx, arg)
}

func (s *reminderTxStore) ClearDeliveries(ctx context.Context, arg db.ClearDeliveriesParams) error {
	s.clearInTx = s.clearInTx || s.inTx
	return s.fakeStore.ClearDeliveries(ctx, arg)
}

func seedReminder(s *fakeStore, userID string, kind string, itemID pgtype.UUID, occurrence string, remindAt time.Time) db.TaskReminder {
	r := db.TaskReminder{
		ID:         s.newUUID(),
		FamilyID:   pgconv.MustUUID(testFamily),
		UserID:     pgconv.MustUUID(userID),
		Kind:       kind,
		ItemID:     itemID,
		Occurrence: occurrence,
		RemindAt:   pgtype.Timestamptz{Time: remindAt, Valid: true},
		CreatedAt:  now(),
	}
	s.reminders[id(r.FamilyID)+"|"+id(r.UserID)+"|"+r.Kind+"|"+id(r.ItemID)+"|"+r.Occurrence] = r
	return r
}

func setTaskOccurrence(s *fakeStore, task db.Task, occurrence string) {
	dueAt, err := time.Parse(time.RFC3339, occurrence)
	if err != nil {
		panic(err)
	}
	task.DueOn = pgtype.Date{Time: dueAt.UTC().Truncate(24 * time.Hour), Valid: true}
	task.DueAt = pgtype.Timestamptz{Time: dueAt, Valid: true}
	s.tasks[id(task.ID)] = task
}

func TestListMyDueRemindersUsesTelegramChannelAndCaller(t *testing.T) {
	h, store, _ := newTestHandler(t)
	remindAt := testNow.Add(-time.Minute)
	readyTask := seedTask(store, "Ready", sergiy)
	setTaskOccurrence(store, readyTask, "2026-08-30T12:00:00Z")
	telegramTask := seedTask(store, "Telegram sent", sergiy)
	setTaskOccurrence(store, telegramTask, "2026-08-30T12:01:00Z")
	pushTask := seedTask(store, "Push sent", sergiy)
	setTaskOccurrence(store, pushTask, "2026-08-30T12:02:00Z")
	otherTask := seedTask(store, "Other user", olena)
	setTaskOccurrence(store, otherTask, "2026-08-30T12:03:00Z")
	futureTask := seedTask(store, "Future", sergiy)
	setTaskOccurrence(store, futureTask, "2026-08-30T12:04:00Z")
	ready := seedReminder(store, sergiy, kindTaskDue, readyTask.ID, "2026-08-30T12:00:00Z", remindAt)
	telegramSent := seedReminder(store, sergiy, kindTaskDue, telegramTask.ID, "2026-08-30T12:01:00Z", remindAt)
	pushOnly := seedReminder(store, sergiy, kindTaskDue, pushTask.ID, "2026-08-30T12:02:00Z", remindAt)
	seedReminder(store, olena, kindTaskDue, otherTask.ID, "2026-08-30T12:03:00Z", remindAt)
	future := seedReminder(store, sergiy, kindTaskDue, futureTask.ID, "2026-08-30T12:04:00Z", testNow.Add(time.Minute))
	store.deliveries[id(telegramSent.ID)+"|telegram"] = db.ReminderDelivery{ReminderID: telegramSent.ID, Channel: "telegram"}
	store.deliveries[id(pushOnly.ID)+"|push"] = db.ReminderDelivery{ReminderID: pushOnly.ID, Channel: "push"}

	resp, err := h.ListMyDueReminders(ctxOf(sergiy), connect.NewRequest(&tasksv1.ListMyDueRemindersRequest{}))
	if err != nil {
		t.Fatalf("ListMyDueReminders: %v", err)
	}
	got := make(map[string]bool, len(resp.Msg.Reminders))
	for _, reminder := range resp.Msg.Reminders {
		got[reminder.Id] = true
	}
	if len(got) != 2 || !got[id(ready.ID)] || !got[id(pushOnly.ID)] {
		t.Fatalf("reminders = %v, want ready and push-only reminders", got)
	}
	if got[id(telegramSent.ID)] || got[id(future.ID)] {
		t.Fatalf("reminders include delivered or future reminder: %v", got)
	}
}

func TestAckReminderRecordsTelegramDelivery(t *testing.T) {
	h, store, _ := newTestHandler(t)
	task := seedTask(store, "Due", sergiy)
	task.DueOn = pgtype.Date{Time: time.Date(2026, 8, 30, 0, 0, 0, 0, time.UTC), Valid: true}
	task.DueAt = pgtype.Timestamptz{Time: time.Date(2026, 8, 30, 12, 0, 0, 0, time.UTC), Valid: true}
	store.tasks[id(task.ID)] = task
	r := seedReminder(store, sergiy, kindTaskDue, task.ID, task.DueAt.Time.UTC().Format(time.RFC3339), testNow.Add(-time.Minute))

	_, err := h.AckReminder(ctxOf(sergiy), connect.NewRequest(&tasksv1.AckReminderRequest{ReminderId: id(r.ID)}))
	if err != nil {
		t.Fatalf("AckReminder: %v", err)
	}
	if _, ok := store.deliveries[id(r.ID)+"|telegram"]; !ok {
		t.Fatal("acknowledged reminder has no telegram delivery record")
	}
	if _, ok := store.deliveries[id(r.ID)+"|push"]; ok {
		t.Fatal("acknowledging a Telegram reminder recorded a push delivery")
	}
}

func TestAckReminderRejectsNonexistentAndStaleOccurrences(t *testing.T) {
	h, store, _ := newTestHandler(t)
	if _, err := h.AckReminder(ctxOf(sergiy), connect.NewRequest(&tasksv1.AckReminderRequest{ReminderId: "00000000-0000-4000-8000-000000000099"})); err == nil {
		t.Error("nonexistent reminder returned no error, want NotFound")
	} else if code := connect.CodeOf(err); code != connect.CodeNotFound {
		t.Errorf("nonexistent reminder code = %v, want NotFound", code)
	}

	task := seedTask(store, "Moved deadline", sergiy)
	task.DueOn = pgtype.Date{Time: time.Date(2026, 9, 1, 0, 0, 0, 0, time.UTC), Valid: true}
	task.DueAt = pgtype.Timestamptz{Time: time.Date(2026, 9, 1, 9, 0, 0, 0, time.UTC), Valid: true}
	store.tasks[id(task.ID)] = task
	stale := seedReminder(store, sergiy, kindTaskDue, task.ID, "2026-08-31T09:00:00Z", testNow.Add(-time.Minute))
	if _, err := h.AckReminder(ctxOf(sergiy), connect.NewRequest(&tasksv1.AckReminderRequest{ReminderId: id(stale.ID)})); err == nil {
		t.Error("stale reminder returned no error, want NotFound")
	} else if code := connect.CodeOf(err); code != connect.CodeNotFound {
		t.Errorf("stale reminder code = %v, want NotFound", code)
	}
	if _, err := h.SnoozeReminder(ctxOf(sergiy), connect.NewRequest(&tasksv1.SnoozeReminderRequest{
		ReminderId: id(stale.ID), Option: tasksv1.SnoozeOption_SNOOZE_OPTION_ONE_HOUR,
	})); err == nil {
		t.Error("stale snooze returned no error, want NotFound")
	} else if code := connect.CodeOf(err); code != connect.CodeNotFound {
		t.Errorf("stale snooze code = %v, want NotFound", code)
	}
	for _, r := range store.reminders {
		if same(r.ID, stale.ID) && r.AckedAt.Valid {
			t.Fatal("stale reminder was acknowledged")
		}
	}
}

func TestSnoozeReminderClearsAckAndDeliveriesAtomically(t *testing.T) {
	store := &reminderTxStore{fakeStore: newFakeStore()}
	seedHousehold(store.fakeStore)
	loc, err := time.LoadLocation("America/New_York")
	if err != nil {
		t.Fatal(err)
	}
	settings := store.settings[testFamily]
	settings.Timezone = loc.String()
	store.settings[testFamily] = settings
	h := New(Options{Queries: store, Tx: store, Now: func() time.Time { return testNow }})
	task := seedTask(store.fakeStore, "Due", sergiy)
	setTaskOccurrence(store.fakeStore, task, "2026-08-30T12:00:00Z")
	r := seedReminder(store.fakeStore, sergiy, kindTaskDue, task.ID, "2026-08-30T12:00:00Z", testNow.Add(-time.Minute))
	r.AckedAt = pgtype.Timestamptz{Time: testNow.Add(-time.Hour), Valid: true}
	for key, reminder := range store.reminders {
		if same(reminder.ID, r.ID) {
			store.reminders[key] = r
		}
	}
	store.deliveries[id(r.ID)+"|telegram"] = db.ReminderDelivery{ReminderID: r.ID, Channel: "telegram"}
	store.deliveries[id(r.ID)+"|push"] = db.ReminderDelivery{ReminderID: r.ID, Channel: "push"}

	resp, err := h.SnoozeReminder(ctxOf(sergiy), connect.NewRequest(&tasksv1.SnoozeReminderRequest{
		ReminderId: id(r.ID), Option: tasksv1.SnoozeOption_SNOOZE_OPTION_TOMORROW_MORNING,
	}))
	if err != nil {
		t.Fatalf("SnoozeReminder: %v", err)
	}
	want := time.Date(2026, 8, 31, 9, 0, 0, 0, loc)
	if got := resp.Msg.RemindAt.AsTime(); !got.Equal(want) {
		t.Errorf("remind_at = %v, want %v", got, want)
	}
	for _, reminder := range store.reminders {
		if same(reminder.ID, r.ID) && reminder.AckedAt.Valid {
			t.Fatal("snoozed reminder remained acknowledged")
		}
	}
	if len(store.deliveries) != 0 {
		t.Errorf("deliveries after snooze = %v, want none", store.deliveries)
	}
	if !store.snoozeInTx || !store.clearInTx {
		t.Fatalf("snooze in transaction = %v, clear in transaction = %v", store.snoozeInTx, store.clearInTx)
	}
}

func TestSnoozeReminderRejectsUnknownOptionWithoutMutation(t *testing.T) {
	h, store, _ := newTestHandler(t)
	task := seedTask(store, "Due", sergiy)
	r := seedReminder(store, sergiy, kindTaskDue, task.ID, "2026-08-30T12:00:00Z", testNow.Add(-time.Minute))
	store.deliveries[id(r.ID)+"|telegram"] = db.ReminderDelivery{ReminderID: r.ID, Channel: "telegram"}

	_, err := h.SnoozeReminder(ctxOf(sergiy), connect.NewRequest(&tasksv1.SnoozeReminderRequest{
		ReminderId: id(r.ID), Option: tasksv1.SnoozeOption(99),
	}))
	if code := codeOf(t, err); code != connect.CodeInvalidArgument {
		t.Fatalf("error code = %v, want InvalidArgument", code)
	}
	for _, reminder := range store.reminders {
		if same(reminder.ID, r.ID) && (!reminder.RemindAt.Time.Equal(testNow.Add(-time.Minute)) || reminder.AckedAt.Valid) {
			t.Fatalf("invalid option mutated reminder: %+v", reminder)
		}
	}
	if len(store.deliveries) != 1 {
		t.Fatalf("invalid option changed delivery records: %v", store.deliveries)
	}
}
