package handler

import (
	"context"
	"errors"
	"log/slog"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/nnc/family-manager/libs/go/rpc"
	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/tasks/db"
	"github.com/nnc/family-manager/services/tasks/internal/schedule"
)

const reminderMaxAge = 14 * 24 * time.Hour

func (h *Handler) ListMyDueReminders(
	ctx context.Context, req *connect.Request[tasksv1.ListMyDueRemindersRequest],
) (*connect.Response[tasksv1.ListMyDueRemindersResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.touchKnownMember(ctx, c); err != nil {
		return nil, h.internal(ctx, err, "touch known member")
	}

	now := h.now()
	rows, err := h.q.ListDueRemindersForUser(ctx, db.ListDueRemindersForUserParams{
		FamilyID:  c.familyID,
		UserID:    c.userID,
		Now:       pgTimestamptz(now),
		NotBefore: pgTimestamptz(now.Add(-reminderMaxAge)),
		Channel:   "telegram",
	})
	if err != nil {
		return nil, h.internal(ctx, err, "list due reminders")
	}

	reminders := make([]*tasksv1.Reminder, 0, len(rows))
	for _, r := range rows {
		rem, err := h.toProtoReminder(ctx, c, r, now)
		if err != nil {
			h.log.WarnContext(ctx, "convert reminder", slog.String("error", err.Error()))
			continue
		}
		reminders = append(reminders, rem)
	}

	return connect.NewResponse(&tasksv1.ListMyDueRemindersResponse{Reminders: reminders}), nil
}

func (h *Handler) AckReminder(
	ctx context.Context, req *connect.Request[tasksv1.AckReminderRequest],
) (*connect.Response[tasksv1.AckReminderResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.touchKnownMember(ctx, c); err != nil {
		return nil, h.internal(ctx, err, "touch known member")
	}

	reminderID, err := requireUUID("reminder_id", req.Msg.GetReminderId())
	if err != nil {
		return nil, err
	}

	var rows int64
	err = h.membershipTx(ctx, c, func(q db.Querier) error {
		reminder, err := q.GetReminder(ctx, db.GetReminderParams{ID: reminderID, FamilyID: c.familyID, UserID: c.userID})
		if errors.Is(err, pgx.ErrNoRows) {
			return notFound("reminder")
		}
		if err != nil {
			return h.internal(ctx, err, "get reminder")
		}
		current, err := h.reminderCurrent(ctx, q, c, reminder, h.now())
		if err != nil {
			return err
		}
		if !current {
			return notFound("reminder")
		}
		rows, err = q.AckReminder(ctx, db.AckReminderParams{ID: reminderID, FamilyID: c.familyID, UserID: c.userID})
		if err != nil {
			return h.internal(ctx, err, "ack reminder")
		}
		if rows == 0 {
			return notFound("reminder")
		}
		if err := q.RecordDelivery(ctx, db.RecordDeliveryParams{
			ReminderID: reminderID,
			FamilyID:   c.familyID,
			Channel:    "telegram",
		}); err != nil {
			return h.internal(ctx, err, "record Telegram reminder delivery")
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if rows == 0 {
		return nil, notFound("reminder")
	}

	return connect.NewResponse(&tasksv1.AckReminderResponse{}), nil
}

func (h *Handler) SnoozeReminder(
	ctx context.Context, req *connect.Request[tasksv1.SnoozeReminderRequest],
) (*connect.Response[tasksv1.SnoozeReminderResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.touchKnownMember(ctx, c); err != nil {
		return nil, h.internal(ctx, err, "touch known member")
	}

	reminderID, err := requireUUID("reminder_id", req.Msg.GetReminderId())
	if err != nil {
		return nil, err
	}

	now := h.now()
	var snooze schedule.Snooze
	switch req.Msg.GetOption() {
	case tasksv1.SnoozeOption_SNOOZE_OPTION_ONE_HOUR:
		snooze = schedule.SnoozeOneHour
	case tasksv1.SnoozeOption_SNOOZE_OPTION_TOMORROW_MORNING:
		snooze = schedule.SnoozeTomorrowMorning
	default:
		return nil, invalid("invalid snooze option")
	}
	hh, err := h.household(ctx, c)
	if err != nil {
		return nil, err
	}
	snoozeUntil, err := schedule.SnoozeUntil(snooze, now, hh.loc)
	if err != nil {
		return nil, invalid("invalid snooze option")
	}

	var reminder db.TaskReminder
	err = h.membershipTx(ctx, c, func(q db.Querier) error {
		existing, err := q.GetReminder(ctx, db.GetReminderParams{ID: reminderID, FamilyID: c.familyID, UserID: c.userID})
		if errors.Is(err, pgx.ErrNoRows) {
			return notFound("reminder")
		}
		if err != nil {
			return h.internal(ctx, err, "get reminder")
		}
		current, err := h.reminderCurrent(ctx, q, c, existing, now)
		if err != nil {
			return err
		}
		if !current {
			return notFound("reminder")
		}
		reminder, err = q.SnoozeReminder(ctx, db.SnoozeReminderParams{
			ID: reminderID, FamilyID: c.familyID, UserID: c.userID, RemindAt: pgTimestamptz(snoozeUntil),
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return notFound("reminder")
		}
		if err != nil {
			return h.internal(ctx, err, "snooze reminder")
		}
		if err := q.ClearDeliveries(ctx, db.ClearDeliveriesParams{ReminderID: reminderID, FamilyID: c.familyID}); err != nil {
			return h.internal(ctx, err, "clear reminder deliveries")
		}
		return nil
	})
	if err != nil {
		return nil, err
	}

	return connect.NewResponse(&tasksv1.SnoozeReminderResponse{
		RemindAt: timestamppb.New(reminder.RemindAt.Time),
	}), nil
}

func (h *Handler) GetDigest(
	ctx context.Context, req *connect.Request[tasksv1.GetDigestRequest],
) (*connect.Response[tasksv1.GetDigestResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.touchKnownMember(ctx, c); err != nil {
		return nil, h.internal(ctx, err, "touch known member")
	}

	hh, err := h.household(ctx, c)
	if err != nil {
		return nil, err
	}
	now, loc := h.now(), hh.loc
	dateStr := schedule.Today(now, loc)
	today, err := time.ParseInLocation(schedule.DateLayout, dateStr, loc)
	if err != nil {
		return nil, h.internal(ctx, err, "parse family-local date")
	}

	sent, err := h.q.GetDigestSent(ctx, db.GetDigestSentParams{
		FamilyID: c.familyID, UserID: c.userID, SentOn: pgDate(today),
	})
	if err != nil {
		return nil, h.internal(ctx, err, "check digest sent")
	}

	tasksRows, err := h.q.ListTasks(ctx, db.ListTasksParams{
		FamilyID: c.familyID, Status: "open", Assignee: c.userID,
	})
	if err != nil {
		return nil, h.internal(ctx, err, "list tasks for digest")
	}

	var todayTasks []*tasksv1.Task
	var overdueTasks []*tasksv1.Task
	assignees, err := assigneesOf(ctx, h.q, c, taskIDs(tasksRows))
	if err != nil {
		return nil, h.internal(ctx, err, "list assignees")
	}

	for _, t := range tasksRows {
		pb := toProtoTask(t, assignees[id(t.ID)], now, loc)
		dl := deadlineOf(t)
		if !dl.IsZero() && dl.Overdue(now, loc) {
			overdueTasks = append(overdueTasks, pb)
		} else if dl.On == dateStr {
			todayTasks = append(todayTasks, pb)
		}
	}

	birthdaysRows, err := h.q.ListBirthdays(ctx, c.familyID)
	if err != nil {
		return nil, h.internal(ctx, err, "list birthdays for digest")
	}

	var upcomingBirthdays []*tasksv1.Birthday
	for _, b := range birthdaysRows {
		occ := schedule.NextOccurrence(int(b.Day), int(b.Month), birthYear(b), now.In(loc))
		if occ.DaysUntil >= 0 && occ.DaysUntil <= 7 {
			upcomingBirthdays = append(upcomingBirthdays, toProtoBirthday(b, now, loc))
		}
	}

	lastSent := ""
	if sent {
		lastSent = dateStr
	}
	due := (len(todayTasks) > 0 || len(overdueTasks) > 0 || len(upcomingBirthdays) > 0) &&
		schedule.DigestDue(now, loc, lastSent)

	return connect.NewResponse(&tasksv1.GetDigestResponse{
		Date:              dateStr,
		Due:               due,
		Today:             todayTasks,
		Overdue:           overdueTasks,
		UpcomingBirthdays: upcomingBirthdays,
	}), nil
}

func (h *Handler) MarkDigestSent(
	ctx context.Context, req *connect.Request[tasksv1.MarkDigestSentRequest],
) (*connect.Response[tasksv1.MarkDigestSentResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.touchKnownMember(ctx, c); err != nil {
		return nil, h.internal(ctx, err, "touch known member")
	}

	dateStr := req.Msg.GetDate()
	if dateStr == "" {
		return nil, reject(rpc.ReasonInvalidDate, map[string]string{rpc.ParamField: "date"}, "date is required")
	}
	date, err := time.Parse(schedule.DateLayout, dateStr)
	if err != nil {
		return nil, reject(rpc.ReasonInvalidDate, map[string]string{rpc.ParamField: "date"}, "invalid date format: %v", err)
	}

	if err := h.membershipTx(ctx, c, func(q db.Querier) error {
		return q.MarkDigestSent(ctx, db.MarkDigestSentParams{FamilyID: c.familyID, UserID: c.userID, SentOn: pgDate(date), MembershipGeneration: c.generation})
	}); err != nil {
		return nil, h.internal(ctx, err, "mark digest sent")
	}

	return connect.NewResponse(&tasksv1.MarkDigestSentResponse{}), nil
}

func (h *Handler) toProtoReminder(ctx context.Context, c caller, r db.TaskReminder, now time.Time) (*tasksv1.Reminder, error) {
	var kind tasksv1.ReminderKind
	switch r.Kind {
	case kindTaskDue:
		kind = tasksv1.ReminderKind_REMINDER_KIND_TASK_DUE
	case kindBirthday:
		kind = tasksv1.ReminderKind_REMINDER_KIND_BIRTHDAY
	default:
		return nil, errors.New("unknown reminder kind")
	}

	var task *tasksv1.Task
	var birthday *tasksv1.Birthday

	switch r.Kind {
	case kindTaskDue:
		t, err := h.q.GetTask(ctx, db.GetTaskParams{ID: r.ItemID, FamilyID: r.FamilyID})
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, notFound("reminder item")
		}
		if err != nil {
			return nil, err
		}
		current, err := h.reminderCurrent(ctx, h.q, c, r, now)
		if err != nil {
			return nil, err
		}
		if !current {
			return nil, notFound("reminder")
		}
		assignees, err := assigneesOf(ctx, h.q, c, []pgtype.UUID{r.ItemID})
		if err != nil {
			return nil, err
		}
		task = toProtoTask(t, assignees[id(r.ItemID)], now, h.familyLoc(ctx, c))
	case kindBirthday:
		b, err := h.q.GetBirthday(ctx, db.GetBirthdayParams{ID: r.ItemID, FamilyID: r.FamilyID})
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, notFound("reminder item")
		}
		if err != nil {
			return nil, err
		}
		current, err := h.reminderCurrent(ctx, h.q, c, r, now)
		if err != nil {
			return nil, err
		}
		if !current {
			return nil, notFound("reminder")
		}
		birthday = toProtoBirthday(b, now, h.familyLoc(ctx, c))
	}

	return &tasksv1.Reminder{
		Id:       id(r.ID),
		Kind:     kind,
		Task:     task,
		Birthday: birthday,
		RemindAt: timestamppb.New(r.RemindAt.Time),
	}, nil
}

func (h *Handler) reminderCurrent(ctx context.Context, q db.Querier, c caller, reminder db.TaskReminder, now time.Time) (bool, error) {
	switch reminder.Kind {
	case kindTaskDue:
		task, err := q.GetTask(ctx, db.GetTaskParams{ID: reminder.ItemID, FamilyID: reminder.FamilyID})
		if errors.Is(err, pgx.ErrNoRows) {
			return false, nil
		}
		if err != nil {
			return false, h.internal(ctx, err, "get reminder task")
		}
		return task.DueAt.Valid && task.DueAt.Time.UTC().Format(time.RFC3339) == reminder.Occurrence, nil
	case kindBirthday:
		birthday, err := q.GetBirthday(ctx, db.GetBirthdayParams{ID: reminder.ItemID, FamilyID: reminder.FamilyID})
		if errors.Is(err, pgx.ErrNoRows) {
			return false, nil
		}
		if err != nil {
			return false, h.internal(ctx, err, "get reminder birthday")
		}
		loc := h.familyLoc(ctx, c)
		occurrence := schedule.NextOccurrence(int(birthday.Day), int(birthday.Month), birthYear(birthday), now.In(loc))
		date := occurrence.On.Format(schedule.DateLayout)
		return reminder.Occurrence == date || strings.HasPrefix(reminder.Occurrence, date+"-"), nil
	default:
		return false, nil
	}
}
