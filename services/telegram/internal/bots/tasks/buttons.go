package tasks

import (
	"context"
	"fmt"
	"strconv"

	"connectrpc.com/connect"

	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/telegram/internal/bot"
	"github.com/nnc/family-manager/services/telegram/internal/i18n"
)

func (c *client) reminder(ctx context.Context, cc *bot.Context) error {
	res, err := c.rpc.ListMyDueReminders(ctx, connect.NewRequest(&tasksv1.ListMyDueRemindersRequest{}))
	if err != nil {
		return err
	}

	reminders := res.Msg.GetReminders()
	if len(reminders) == 0 {
		return cc.Reply(ctx, cc.T(i18n.TasksNothingOpen))
	}

	for _, r := range reminders {
		if err := c.sendReminder(ctx, cc, r); err != nil {
			return err
		}
	}
	return nil
}

func (c *client) sendReminder(ctx context.Context, cc *bot.Context, r *tasksv1.Reminder) error {
	var title, dueStr string
	switch r.GetKind() {
	case tasksv1.ReminderKind_REMINDER_KIND_TASK_DUE:
		task := r.GetTask()
		title = task.GetTitle()
		if task.GetDueTime() != "" {
			dueStr = task.GetDueOn() + " " + task.GetDueTime()[:5]
		} else {
			dueStr = task.GetDueOn()
		}
	case tasksv1.ReminderKind_REMINDER_KIND_BIRTHDAY:
		bday := r.GetBirthday()
		title = bday.GetName()
		dueStr = bday.GetNextOn()
	default:
		return nil
	}

	keyboard := bot.Keyboard{
		bot.Row(
			bot.Data(cc.T(i18n.TasksButtonDone), fmt.Sprintf("tack:%s", r.GetId())),
			bot.Data(cc.T(i18n.TasksButtonHour), fmt.Sprintf("tsnz:%s:1", r.GetId())),
			bot.Data(cc.T(i18n.TasksButtonTomorrow), fmt.Sprintf("tsnz:%s:2", r.GetId())),
		),
	}

	text := bot.Lines(
		bot.Bold(cc.T(i18n.TasksReminderTitle)),
		"",
		fmt.Sprintf(cc.T(i18n.TasksReminderDue), bot.Esc(title), dueStr),
	)

	return cc.Send(ctx, text, keyboard)
}

func (c *client) ackReminder(ctx context.Context, cc *bot.Context) error {
	reminderID := cc.Payload()
	if reminderID == "" {
		return bot.Invalid("%s", cc.T(i18n.TasksGone))
	}

	req := connect.NewRequest(&tasksv1.AckReminderRequest{
		ReminderId: reminderID,
	})
	cc.Authorize(req)

	_, err := c.rpc.AckReminder(ctx, req)
	if err != nil {
		if connect.CodeOf(err) == connect.CodeNotFound {
			return bot.Invalid("%s", cc.T(i18n.TasksGone))
		}
		return err
	}

	return cc.Show(ctx, bot.Lines(
		bot.Bold(cc.T(i18n.TasksMarkedDone)),
		"",
		cc.T(i18n.TasksDoneOK),
	), bot.Keyboard{bot.Row(bot.Data(cc.T(i18n.Menu), "home"))})
}

func (c *client) snoozeReminder(ctx context.Context, cc *bot.Context) error {
	payload := cc.Payload()
	if payload == "" {
		return bot.Invalid("%s", cc.T(i18n.TasksGone))
	}

	parts := splitPayload(payload)
	if len(parts) != 2 {
		return bot.Invalid("%s", cc.T(i18n.TasksGone))
	}
	reminderID := parts[0]
	option, err := strconv.Atoi(parts[1])
	if err != nil {
		return bot.Invalid("%s", cc.T(i18n.TasksGone))
	}

	var snoozeOpt tasksv1.SnoozeOption
	switch option {
	case 1:
		snoozeOpt = tasksv1.SnoozeOption_SNOOZE_OPTION_ONE_HOUR
	case 2:
		snoozeOpt = tasksv1.SnoozeOption_SNOOZE_OPTION_TOMORROW_MORNING
	default:
		return bot.Invalid("%s", cc.T(i18n.TasksGone))
	}

	req := connect.NewRequest(&tasksv1.SnoozeReminderRequest{
		ReminderId: reminderID,
		Option:     snoozeOpt,
	})
	cc.Authorize(req)

	res, err := c.rpc.SnoozeReminder(ctx, req)
	if err != nil {
		if connect.CodeOf(err) == connect.CodeNotFound {
			return bot.Invalid("%s", cc.T(i18n.TasksGone))
		}
		return err
	}

	nextRemind := res.Msg.GetRemindAt().AsTime()
	var whenStr string
	switch snoozeOpt {
	case tasksv1.SnoozeOption_SNOOZE_OPTION_ONE_HOUR:
		whenStr = nextRemind.Format("15:04")
	case tasksv1.SnoozeOption_SNOOZE_OPTION_TOMORROW_MORNING:
		whenStr = cc.T(i18n.TasksButtonTomorrow)
	}

	return cc.Show(ctx, bot.Lines(
		bot.Bold(cc.T(i18n.TasksSnoozed, whenStr)),
	), bot.Keyboard{bot.Row(bot.Data(cc.T(i18n.Menu), "home"))})
}

func splitPayload(payload string) []string {
	var parts []string
	current := ""
	for _, r := range payload {
		if r == ':' {
			parts = append(parts, current)
			current = ""
		} else {
			current += string(r)
		}
	}
	if current != "" {
		parts = append(parts, current)
	}
	return parts
}