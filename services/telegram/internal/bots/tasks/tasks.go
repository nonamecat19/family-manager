package tasks

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/sdk/go/tasks/v1/tasksv1connect"
	"github.com/nnc/family-manager/services/telegram/internal/bot"
	"github.com/nnc/family-manager/services/telegram/internal/i18n"
)

const intro = string(i18n.TasksIntro)

type client struct {
	rpc tasksv1connect.TasksServiceClient
}

func Bot(httpClient *http.Client, addr string) bot.Options {
	c := &client{rpc: tasksv1connect.NewTasksServiceClient(httpClient, addr, connect.WithInterceptors(rpc.ObserveClient()))}

	return bot.Options{
		Intro: intro,
		Home:  c.home,
		Commands: []bot.Command{
			{Name: "add", Args: "[title] [today|tomorrow|YYYY-MM-DD] [HH:MM]", Help: string(i18n.HelpTasksAdd), Run: c.add},
			{Name: "today", Help: string(i18n.HelpTasksToday), Run: c.today},
			{Name: "mine", Help: string(i18n.HelpTasksMine), Run: c.mine},
			{Name: "done", Help: string(i18n.HelpTasksDone), Run: c.done},
			{Name: "remind", Help: string(i18n.HelpTasksRemind), Run: c.remind},
			{Name: "digest", Help: string(i18n.HelpTasksDigest), Run: c.digest},
		},
		Callbacks: []bot.Callback{
			{Prefix: "tdone", Run: c.donePick},
			{Prefix: "rma", Run: c.remindAck},
			{Prefix: "rms1", Run: c.remindSnooze1h},
			{Prefix: "rmsd", Run: c.remindSnoozeDay},
		},
		OnText: c.onText,
	}
}

func BotWithClient(rpc tasksv1connect.TasksServiceClient) bot.Options {
	c := &client{rpc: rpc}

	return bot.Options{
		Intro: intro,
		Home:  c.home,
		Commands: []bot.Command{
			{Name: "add", Args: "[title] [today|tomorrow|YYYY-MM-DD] [HH:MM]", Help: string(i18n.HelpTasksAdd), Run: c.add},
			{Name: "today", Help: string(i18n.HelpTasksToday), Run: c.today},
			{Name: "mine", Help: string(i18n.HelpTasksMine), Run: c.mine},
			{Name: "done", Help: string(i18n.HelpTasksDone), Run: c.done},
			{Name: "remind", Help: string(i18n.HelpTasksRemind), Run: c.remind},
			{Name: "digest", Help: string(i18n.HelpTasksDigest), Run: c.digest},
		},
		Callbacks: []bot.Callback{
			{Prefix: "tdone", Run: c.donePick},
			{Prefix: "rma", Run: c.remindAck},
			{Prefix: "rms1", Run: c.remindSnooze1h},
			{Prefix: "rmsd", Run: c.remindSnoozeDay},
		},
		OnText: c.onText,
	}
}

func (c *client) add(ctx context.Context, cc *bot.Context) error {
	if cc.Args == "" {
		return cc.Reply(ctx, cc.T(i18n.TasksAddUsage))
	}

	now := cc.Now(ctx)
	title, dueOn, dueTime, badTime := parseAddArgs(now, cc.Args)
	if badTime {
		return bot.Invalid("%s", cc.T(i18n.TasksBadDate))
	}
	if title == "" {
		return cc.Reply(ctx, cc.T(i18n.TasksAddUsage))
	}

	if dueOn != "" {
		parsed := parseDate(now, dueOn)
		if parsed == "" {
			return bot.Invalid("%s", cc.T(i18n.TasksBadDate))
		}
		dueOn = parsed
	}

	req := connect.NewRequest(&tasksv1.CreateTaskRequest{
		Title:   title,
		DueOn:   dueOn,
		DueTime: dueTime,
	})
	cc.Authorize(req)

	res, err := c.rpc.CreateTask(ctx, req)
	if err != nil {
		return err
	}

	return cc.Reply(ctx, cc.T(i18n.TasksAdded, bot.Esc(res.Msg.GetTask().GetTitle())))
}

func parseAddArgs(now time.Time, args string) (title, dueOn, dueTime string, badTime bool) {
	parts := strings.Fields(args)
	if len(parts) == 0 {
		return "", "", "", false
	}

	todayStr := now.Format(time.DateOnly)
	tomorrowStr := now.AddDate(0, 0, 1).Format(time.DateOnly)

	dateKeywords := map[string]string{
		"today":    todayStr,
		"tomorrow": tomorrowStr,
		"сьогодні": todayStr,
		"завтра":   tomorrowStr,
	}

	titleParts := []string{}
	for i, part := range parts {
		lower := strings.ToLower(part)
		if val, ok := dateKeywords[lower]; ok {
			dueOn = val
			if i+1 < len(parts) && strings.Contains(parts[i+1], ":") {
				if !looksLikeTime(parts[i+1]) {
					return "", "", "", true
				}
				dueTime = parts[i+1]
			}
			titleParts = append(titleParts, parts[:i]...)
			return strings.Join(titleParts, " "), dueOn, dueTime, false
		}
		if looksLikeDate(part) {
			dueOn = part
			if i+1 < len(parts) && strings.Contains(parts[i+1], ":") {
				if !looksLikeTime(parts[i+1]) {
					return "", "", "", true
				}
				dueTime = parts[i+1]
			}
			titleParts = append(titleParts, parts[:i]...)
			return strings.Join(titleParts, " "), dueOn, dueTime, false
		}
		if looksLikeTime(part) && i > 0 {
			if looksLikeDate(parts[i-1]) {
				dueOn = parts[i-1]
				dueTime = part
				titleParts = append(titleParts, parts[:i-1]...)
				return strings.Join(titleParts, " "), dueOn, dueTime, false
			}
		}
		titleParts = append(titleParts, part)
	}

	return strings.Join(titleParts, " "), "", "", false
}

func looksLikeTime(s string) bool {
	if len(s) != len("15:04") {
		return false
	}
	t, err := time.Parse("15:04", s)
	return err == nil && t.Format("15:04") == s
}

func looksLikeDate(s string) bool {
	if len(s) != 10 {
		return false
	}
	if s[4] != '-' || s[7] != '-' {
		return false
	}
	return true
}

func (c *client) today(ctx context.Context, cc *bot.Context) error {
	res, err := c.list(ctx, cc, &tasksv1.ListTasksRequest{
		Filter: tasksv1.TaskFilter_TASK_FILTER_OPEN,
	})
	if err != nil {
		return err
	}

	todayStr := cc.Now(ctx).Format(time.DateOnly)
	var filtered []*tasksv1.Task
	for _, t := range res {
		if t.GetDueOn() == todayStr {
			filtered = append(filtered, t)
		}
	}
	return c.showTasks(ctx, cc, filtered, i18n.TasksToday)
}

func (c *client) mine(ctx context.Context, cc *bot.Context) error {
	res, err := c.list(ctx, cc, &tasksv1.ListTasksRequest{
		Filter: tasksv1.TaskFilter_TASK_FILTER_MINE,
	})
	if err != nil {
		return err
	}

	var filtered []*tasksv1.Task
	for _, t := range res {
		if t.GetStatus() == tasksv1.TaskStatus_TASK_STATUS_OPEN {
			filtered = append(filtered, t)
		}
	}
	return c.showTasks(ctx, cc, filtered, i18n.TasksMine)
}

func (c *client) done(ctx context.Context, cc *bot.Context) error {
	res, err := c.list(ctx, cc, &tasksv1.ListTasksRequest{
		Filter: tasksv1.TaskFilter_TASK_FILTER_OPEN,
	})
	if err != nil {
		return err
	}

	if len(res) == 0 {
		return cc.Reply(ctx, cc.T(i18n.TasksNothingOpen))
	}

	var buttons []bot.Button
	for _, t := range res {
		if t.GetStatus() == tasksv1.TaskStatus_TASK_STATUS_OPEN {
			buttons = append(buttons, bot.Data(cc.T(i18n.TasksButtonDone)+" "+bot.Esc(t.GetTitle()), fmt.Sprintf("tdone:%s", t.GetId())))
		}
	}

	if len(buttons) == 0 {
		return cc.Reply(ctx, cc.T(i18n.TasksNothingOpen))
	}

	keyboard := bot.Keyboard{}.Grid(buttons, 1)
	keyboard = append(keyboard, bot.Row(bot.Data(cc.T(i18n.Back), "home")))

	return cc.Send(ctx, bot.Lines(
		bot.Bold(cc.T(i18n.TasksPickDone)),
		"",
	), keyboard)
}

func (c *client) donePick(ctx context.Context, cc *bot.Context) error {
	taskID := cc.Payload()
	if taskID == "" {
		return bot.Invalid("%s", cc.T(i18n.TasksGone))
	}

	req := connect.NewRequest(&tasksv1.CompleteTaskRequest{
		TaskId: taskID,
	})
	cc.Authorize(req)

	res, err := c.rpc.CompleteTask(ctx, req)
	if err != nil {
		if connect.CodeOf(err) == connect.CodeNotFound {
			return bot.Invalid("%s", cc.T(i18n.TasksGone))
		}
		if connect.CodeOf(err) == connect.CodeFailedPrecondition {
			return bot.Invalid("%s", cc.T(i18n.TasksAlreadyDone))
		}
		return err
	}

	return cc.Show(ctx, bot.Lines(
		bot.Bold(cc.T(i18n.TasksMarkedDone)),
		"",
		cc.T(i18n.TasksDoneOK, bot.Esc(res.Msg.GetTask().GetTitle())),
	), bot.Keyboard{bot.Row(bot.Data(cc.T(i18n.Menu), "home"))})
}

func (c *client) list(ctx context.Context, cc *bot.Context, req *tasksv1.ListTasksRequest) ([]*tasksv1.Task, error) {
	connReq := connect.NewRequest(req)
	cc.Authorize(connReq)

	res, err := c.rpc.ListTasks(ctx, connReq)
	if err != nil {
		return nil, err
	}
	return res.Msg.GetTasks(), nil
}

func (c *client) showTasks(ctx context.Context, cc *bot.Context, tasks []*tasksv1.Task, titleKey i18n.Key) error {
	if len(tasks) == 0 {
		var nothingKey i18n.Key
		switch titleKey {
		case i18n.TasksToday:
			nothingKey = i18n.TasksNothingToday
		case i18n.TasksMine:
			nothingKey = i18n.TasksNothingMine
		default:
			nothingKey = i18n.TasksNothingOpen
		}
		return cc.Reply(ctx, cc.T(nothingKey))
	}

	lines := []string{bot.Bold(cc.T(titleKey)), ""}
	for _, t := range tasks {
		line := bot.Bold(bot.Esc(t.GetTitle()))
		if t.GetDueOn() != "" {
			dueTime := ""
			if t.GetDueTime() != "" {
				dueTime = " " + t.GetDueTime()[:5]
			}
			line += "\n      " + cc.T(i18n.TasksDueOn, cc.Locale().ISODate(t.GetDueOn(), cc.Now(ctx))+dueTime)
		} else {
			line += "\n      " + cc.T(i18n.TasksNoDeadline)
		}
		priority := formatPriority(cc, t.GetPriority())
		line += " · " + priority
		lines = append(lines, line)
	}

	return cc.Send(ctx, strings.Join(lines, "\n"), bot.Keyboard{bot.Row(bot.Data(cc.T(i18n.Menu), "home"))})
}

func (c *client) onText(ctx context.Context, cc *bot.Context) error {
	return cc.Reply(ctx, bot.Italic(cc.T(i18n.OnlyButtons)))
}

func parseDate(now time.Time, raw string) string {
	raw = strings.TrimSpace(strings.ToLower(raw))

	switch raw {
	case "today", "сьогодні":
		return now.Format(time.DateOnly)
	case "tomorrow", "завтра":
		return now.AddDate(0, 0, 1).Format(time.DateOnly)
	}

	if _, err := time.Parse(time.DateOnly, raw); err == nil {
		return raw
	}

	return ""
}

func (c *client) remind(ctx context.Context, cc *bot.Context) error {
	req := connect.NewRequest(&tasksv1.ListMyDueRemindersRequest{})
	cc.Authorize(req)
	res, err := c.rpc.ListMyDueReminders(ctx, req)
	if err != nil {
		return err
	}

	if len(res.Msg.Reminders) == 0 {
		return cc.Reply(ctx, cc.T(i18n.TasksNothingDue))
	}

	lines := []string{bot.Bold(cc.T(i18n.TasksReminderTitle)), ""}
	keyboard := bot.Keyboard{}

	for _, r := range res.Msg.Reminders {
		var line string
		switch r.GetKind() {
		case tasksv1.ReminderKind_REMINDER_KIND_TASK_DUE:
			task := r.GetTask()
			if task == nil {
				continue
			}
			line = cc.T(i18n.TasksReminderDue, bot.Esc(task.GetTitle()), cc.Locale().DateTime(r.GetRemindAt().AsTime(), cc.Now(ctx))) + "\n"
		case tasksv1.ReminderKind_REMINDER_KIND_BIRTHDAY:
			birthday := r.GetBirthday()
			if birthday == nil {
				continue
			}
			if birthday.GetDaysUntil() == 0 {
				line = cc.T(i18n.TasksBirthdayToday, bot.Esc(birthday.GetName())) + "\n"
			} else {
				line = cc.T(i18n.TasksBirthdayIn, bot.Esc(birthday.GetName()), bot.Esc(cc.Locale().ISODate(birthday.GetNextOn(), cc.Now(ctx))), birthday.GetDaysUntil()) + "\n"
			}
		}
		lines = append(lines, line)

		keyboard = append(keyboard,
			bot.Row(
				bot.Data(cc.T(i18n.TasksButtonDone), fmt.Sprintf("rma:%s", r.GetId())),
				bot.Data(cc.T(i18n.TasksButtonHour), fmt.Sprintf("rms1:%s", r.GetId())),
				bot.Data(cc.T(i18n.TasksButtonTomorrow), fmt.Sprintf("rmsd:%s", r.GetId())),
			),
		)
	}
	keyboard = append(keyboard, bot.Row(bot.Data(cc.T(i18n.Menu), "home")))

	return cc.Send(ctx, strings.Join(lines, "\n"), keyboard)
}

func (c *client) remindAck(ctx context.Context, cc *bot.Context) error {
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

	return cc.Toast(ctx, cc.T(i18n.TasksMarkedDone))
}

func (c *client) remindSnooze1h(ctx context.Context, cc *bot.Context) error {
	reminderID := cc.Payload()
	if reminderID == "" {
		return bot.Invalid("%s", cc.T(i18n.TasksGone))
	}

	req := connect.NewRequest(&tasksv1.SnoozeReminderRequest{
		ReminderId: reminderID,
		Option:     tasksv1.SnoozeOption_SNOOZE_OPTION_ONE_HOUR,
	})
	cc.Authorize(req)

	res, err := c.rpc.SnoozeReminder(ctx, req)
	if err != nil {
		if connect.CodeOf(err) == connect.CodeNotFound {
			return bot.Invalid("%s", cc.T(i18n.TasksGone))
		}
		return err
	}

	return cc.Toast(ctx, cc.T(i18n.TasksSnoozed, cc.Locale().DateTime(res.Msg.GetRemindAt().AsTime(), cc.Now(ctx))))
}

func (c *client) remindSnoozeDay(ctx context.Context, cc *bot.Context) error {
	reminderID := cc.Payload()
	if reminderID == "" {
		return bot.Invalid("%s", cc.T(i18n.TasksGone))
	}

	req := connect.NewRequest(&tasksv1.SnoozeReminderRequest{
		ReminderId: reminderID,
		Option:     tasksv1.SnoozeOption_SNOOZE_OPTION_TOMORROW_MORNING,
	})
	cc.Authorize(req)

	res, err := c.rpc.SnoozeReminder(ctx, req)
	if err != nil {
		if connect.CodeOf(err) == connect.CodeNotFound {
			return bot.Invalid("%s", cc.T(i18n.TasksGone))
		}
		return err
	}

	return cc.Toast(ctx, cc.T(i18n.TasksSnoozed, cc.Locale().DateTime(res.Msg.GetRemindAt().AsTime(), cc.Now(ctx))))
}

func (c *client) digest(ctx context.Context, cc *bot.Context) error {
	req := connect.NewRequest(&tasksv1.GetDigestRequest{})
	cc.Authorize(req)
	res, err := c.rpc.GetDigest(ctx, req)
	if err != nil {
		return err
	}

	if !res.Msg.GetDue() {
		return cc.Reply(ctx, cc.T(i18n.TasksDigestEmpty))
	}

	date := cc.Locale().ISODate(res.Msg.GetDate(), cc.Now(ctx))
	lines := []string{bot.Bold(fmt.Sprintf(cc.T(i18n.TasksDigestTitle), date)), ""}

	if len(res.Msg.GetToday()) > 0 {
		lines = append(lines, bot.Bold(cc.T(i18n.TasksToday)))
		for _, t := range res.Msg.GetToday() {
			dueTime := ""
			if t.GetDueTime() != "" {
				dueTime = " " + t.GetDueTime()[:5]
			}
			lines = append(lines, fmt.Sprintf("• %s%s", bot.Esc(t.GetTitle()), dueTime))
		}
		lines = append(lines, "")
	}

	if len(res.Msg.GetOverdue()) > 0 {
		lines = append(lines, bot.Bold(cc.T(i18n.TasksOverdue)))
		for _, t := range res.Msg.GetOverdue() {
			dueTime := ""
			if t.GetDueTime() != "" {
				dueTime = " " + t.GetDueTime()[:5]
			}
			lines = append(lines, fmt.Sprintf("• %s%s", bot.Esc(t.GetTitle()), dueTime))
		}
		lines = append(lines, "")
	}

	if len(res.Msg.GetUpcomingBirthdays()) > 0 {
		lines = append(lines, bot.Bold(cc.T(i18n.TasksBirthdaysThisWeek)))
		for _, b := range res.Msg.GetUpcomingBirthdays()[:min(len(res.Msg.GetUpcomingBirthdays()), 5)] {
			line := fmt.Sprintf("🎂 %s — %s", bot.Esc(b.GetName()), bot.Esc(cc.Locale().ISODate(b.GetNextOn(), cc.Now(ctx))))
			if b.GetTurningAge() > 0 {
				line += " (" + cc.T(i18n.TasksBirthdayTurning, b.GetTurningAge()) + ")"
			}
			lines = append(lines, line)
		}
		if len(res.Msg.GetUpcomingBirthdays()) > 5 {
			lines = append(lines, fmt.Sprintf(cc.T(i18n.TasksMore), len(res.Msg.GetUpcomingBirthdays())-5))
		}
		lines = append(lines, "")
	}

	keyboard := bot.Keyboard{
		bot.Row(bot.Data(cc.T(i18n.Menu), "home")),
	}

	return cc.Send(ctx, strings.Join(lines, "\n"), keyboard)
}

func formatPriority(cc *bot.Context, p tasksv1.Priority) string {
	switch p {
	case tasksv1.Priority_PRIORITY_LOW:
		return cc.T(i18n.TasksPriorityLow)
	case tasksv1.Priority_PRIORITY_MEDIUM:
		return cc.T(i18n.TasksPriorityMedium)
	case tasksv1.Priority_PRIORITY_HIGH:
		return cc.T(i18n.TasksPriorityHigh)
	case tasksv1.Priority_PRIORITY_URGENT:
		return cc.T(i18n.TasksPriorityUrgent)
	default:
		return ""
	}
}
