package scheduler

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/nnc/family-manager/libs/go/rpc"
	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/telegram/db"
	"github.com/nnc/family-manager/services/telegram/internal/bot"
	"github.com/nnc/family-manager/services/telegram/internal/i18n"
	"github.com/nnc/family-manager/services/telegram/internal/session"
	"github.com/nnc/family-manager/services/telegram/internal/telegram"
)

const ackTimeout = 5 * time.Second

type linkLister interface {
	ListAllLinks(context.Context) ([]db.TelegramLink, error)
}

type sessions interface {
	Session(context.Context, int64) (*session.Session, error)
}

type zones interface {
	Timezone(context.Context, string) (string, error)
}

type tasksClient interface {
	ListMyDueReminders(context.Context, *connect.Request[tasksv1.ListMyDueRemindersRequest]) (*connect.Response[tasksv1.ListMyDueRemindersResponse], error)
	AckReminder(context.Context, *connect.Request[tasksv1.AckReminderRequest]) (*connect.Response[tasksv1.AckReminderResponse], error)
	GetDigest(context.Context, *connect.Request[tasksv1.GetDigestRequest]) (*connect.Response[tasksv1.GetDigestResponse], error)
	MarkDigestSent(context.Context, *connect.Request[tasksv1.MarkDigestSentRequest]) (*connect.Response[tasksv1.MarkDigestSentResponse], error)
}

type messageSender interface {
	SendMessage(context.Context, telegram.SendMessageParams) (telegram.Message, error)
}

type TaskOptions struct {
	Links    linkLister
	Sessions sessions
	Tasks    tasksClient
	Sender   messageSender
	Zones    zones
	Tick     time.Duration
	Now      func() time.Time
	Log      *slog.Logger
}

type TaskScheduler struct {
	links    linkLister
	sessions sessions
	tasks    tasksClient
	sender   messageSender
	zones    zones
	tick     time.Duration
	now      func() time.Time
	log      *slog.Logger
}

func NewTasks(opts TaskOptions) *TaskScheduler {
	now := opts.Now
	if now == nil {
		now = time.Now
	}
	log := opts.Log
	if log == nil {
		log = slog.Default()
	}
	return &TaskScheduler{
		links: opts.Links, sessions: opts.Sessions, tasks: opts.Tasks,
		sender: opts.Sender, zones: opts.Zones, tick: opts.Tick, now: now, log: log,
	}
}

func (s *TaskScheduler) Run(ctx context.Context) {
	if err := s.RunOnce(ctx); err != nil && ctx.Err() == nil {
		s.log.WarnContext(ctx, "tasks scheduler tick", slog.String("error", err.Error()))
	}
	if s.tick <= 0 {
		return
	}
	ticker := time.NewTicker(s.tick)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := s.RunOnce(ctx); err != nil && ctx.Err() == nil {
				s.log.WarnContext(ctx, "tasks scheduler tick", slog.String("error", err.Error()))
			}
		}
	}
}

func (s *TaskScheduler) RunOnce(ctx context.Context) error {
	s.log.DebugContext(ctx, "tasks scheduler tick", slog.Time("at", s.now()))
	started := time.Now()
	links, err := s.links.ListAllLinks(ctx)
	if err != nil {
		if ctx.Err() == nil {
			rpc.ObserveBatch(rpc.WorkerTelegramTasks, started, 0, 0, err)
		}
		return fmt.Errorf("tasks scheduler: list linked users: %w", err)
	}
	var firstErr error
	failed := 0
	defer func() {
		if ctx.Err() == nil {
			rpc.ObserveBatch(rpc.WorkerTelegramTasks, started, len(links)-failed, failed, nil)
		}
	}()
	for _, link := range links {
		if err := ctx.Err(); err != nil {
			return err
		}
		if err := s.deliverForLink(ctx, link); err != nil {
			failed++
			s.log.WarnContext(ctx, "tasks scheduler user delivery",
				slog.Int64("telegram_user_id", link.TelegramUserID),
				slog.String("error", err.Error()))
			if firstErr == nil {
				firstErr = err
			}
		}
	}
	return firstErr
}

func (s *TaskScheduler) deliverForLink(ctx context.Context, link db.TelegramLink) error {
	userSession, err := s.sessions.Session(ctx, link.TelegramUserID)
	if err != nil {
		return fmt.Errorf("tasks scheduler: session for telegram user %d: %w", link.TelegramUserID, err)
	}
	locale := i18n.Match(userSession.Locale)
	now := s.nowFor(ctx, link, userSession)
	remindersReq := connect.NewRequest(&tasksv1.ListMyDueRemindersRequest{})
	authorize(remindersReq, userSession)
	reminders, err := s.tasks.ListMyDueReminders(ctx, remindersReq)
	if err != nil {
		return fmt.Errorf("tasks scheduler: list reminders for telegram user %d: %w", link.TelegramUserID, err)
	}
	var firstErr error
	for _, reminder := range reminders.Msg.GetReminders() {
		if err := ctx.Err(); err != nil {
			return err
		}
		text, keyboard, ok := formatReminder(locale, now, reminder)
		if !ok {
			continue
		}
		if _, err := s.sender.SendMessage(ctx, telegram.SendMessageParams{
			ChatID: link.ChatID, Text: text, ParseMode: "HTML", DisableLinkPreview: true,
			ReplyMarkup: keyboard,
		}); err != nil {
			if firstErr == nil {
				firstErr = fmt.Errorf("tasks scheduler: send reminder %s to telegram user %d: %w", reminder.GetId(), link.TelegramUserID, err)
			}
			continue
		}
		ackReq := connect.NewRequest(&tasksv1.AckReminderRequest{ReminderId: reminder.GetId()})
		authorize(ackReq, userSession)
		ackCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), ackTimeout)
		_, err := s.tasks.AckReminder(ackCtx, ackReq)
		cancel()
		if err != nil && firstErr == nil {
			firstErr = fmt.Errorf("tasks scheduler: acknowledge reminder %s for telegram user %d: %w", reminder.GetId(), link.TelegramUserID, err)
		}
	}
	if err := s.deliverDigest(ctx, link, userSession, locale, now); err != nil && firstErr == nil {
		firstErr = err
	}
	return firstErr
}

func (s *TaskScheduler) nowFor(ctx context.Context, link db.TelegramLink, userSession *session.Session) time.Time {
	var name string
	if s.zones != nil {
		stored, err := s.zones.Timezone(ctx, userSession.AccessToken)
		if err != nil {
			s.log.WarnContext(ctx, "tasks scheduler time zone",
				slog.Int64("telegram_user_id", link.TelegramUserID),
				slog.String("error", err.Error()))
		}
		name = stored
	}
	return s.now().In(i18n.Zone(name))
}

func (s *TaskScheduler) deliverDigest(
	ctx context.Context, link db.TelegramLink, userSession *session.Session, locale i18n.Locale, now time.Time,
) error {
	request := connect.NewRequest(&tasksv1.GetDigestRequest{})
	authorize(request, userSession)
	response, err := s.tasks.GetDigest(ctx, request)
	if err != nil {
		return fmt.Errorf("tasks scheduler: get digest for telegram user %d: %w", link.TelegramUserID, err)
	}
	if !response.Msg.GetDue() {
		return nil
	}
	text := formatDigest(locale, now, response.Msg)
	if _, err := s.sender.SendMessage(ctx, telegram.SendMessageParams{
		ChatID: link.ChatID, Text: text, ParseMode: "HTML", DisableLinkPreview: true,
	}); err != nil {
		return fmt.Errorf("tasks scheduler: send digest to telegram user %d: %w", link.TelegramUserID, err)
	}
	requestMark := connect.NewRequest(&tasksv1.MarkDigestSentRequest{Date: response.Msg.GetDate()})
	authorize(requestMark, userSession)
	markCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), ackTimeout)
	defer cancel()
	if _, err := s.tasks.MarkDigestSent(markCtx, requestMark); err != nil {
		return fmt.Errorf("tasks scheduler: mark digest sent for telegram user %d: %w", link.TelegramUserID, err)
	}
	return nil
}

func authorize(request connect.AnyRequest, userSession *session.Session) {
	request.Header().Set("Authorization", "Bearer "+userSession.AccessToken)
}

func formatReminder(locale i18n.Locale, now time.Time, reminder *tasksv1.Reminder) (string, *telegram.InlineKeyboardMarkup, bool) {
	var line string
	switch reminder.GetKind() {
	case tasksv1.ReminderKind_REMINDER_KIND_TASK_DUE:
		task := reminder.GetTask()
		if task == nil {
			return "", nil, false
		}
		when := ""
		if reminder.GetRemindAt() != nil {
			when = locale.DateTime(reminder.GetRemindAt().AsTime(), now)
		}
		line = i18n.T(locale, i18n.TasksReminderDue, bot.Esc(task.GetTitle()), bot.Esc(when))
	case tasksv1.ReminderKind_REMINDER_KIND_BIRTHDAY:
		birthday := reminder.GetBirthday()
		if birthday == nil {
			return "", nil, false
		}
		if birthday.GetDaysUntil() == 0 {
			line = i18n.T(locale, i18n.TasksBirthdayToday, bot.Esc(birthday.GetName()))
		} else {
			line = i18n.T(locale, i18n.TasksBirthdayIn, bot.Esc(birthday.GetName()), bot.Esc(locale.ISODate(birthday.GetNextOn(), now)), birthday.GetDaysUntil())
		}
	default:
		return "", nil, false
	}
	row := []telegram.InlineKeyboardButton{
		{Text: i18n.T(locale, i18n.TasksButtonDone), CallbackData: "rma:" + reminder.GetId()},
		{Text: i18n.T(locale, i18n.TasksButtonHour), CallbackData: "rms1:" + reminder.GetId()},
		{Text: i18n.T(locale, i18n.TasksButtonTomorrow), CallbackData: "rmsd:" + reminder.GetId()},
	}
	return bot.Bold(i18n.T(locale, i18n.TasksReminderTitle)) + "\n\n" + line,
		&telegram.InlineKeyboardMarkup{InlineKeyboard: [][]telegram.InlineKeyboardButton{row}}, true
}

func formatDigest(locale i18n.Locale, now time.Time, digest *tasksv1.GetDigestResponse) string {
	lines := []string{bot.Bold(i18n.T(locale, i18n.TasksDigestTitle, bot.Esc(locale.ISODate(digest.GetDate(), now)))), ""}
	appendTasks := func(title i18n.Key, tasks []*tasksv1.Task) {
		if len(tasks) == 0 {
			return
		}
		lines = append(lines, bot.Bold(i18n.T(locale, title)))
		for _, task := range tasks {
			dueTime := task.GetDueTime()
			if len(dueTime) >= 5 {
				dueTime = " " + bot.Esc(dueTime[:5])
			} else {
				dueTime = ""
			}
			lines = append(lines, "• "+bot.Esc(task.GetTitle())+dueTime)
		}
		lines = append(lines, "")
	}
	appendTasks(i18n.TasksToday, digest.GetToday())
	appendTasks(i18n.TasksOverdue, digest.GetOverdue())
	if birthdays := digest.GetUpcomingBirthdays(); len(birthdays) > 0 {
		lines = append(lines, bot.Bold(i18n.T(locale, i18n.TasksBirthdaysThisWeek)))
		for _, birthday := range birthdays[:min(len(birthdays), 5)] {
			lines = append(lines, fmt.Sprintf("🎂 %s — %s", bot.Esc(birthday.GetName()), bot.Esc(locale.ISODate(birthday.GetNextOn(), now))))
		}
		if len(birthdays) > 5 {
			lines = append(lines, i18n.T(locale, i18n.TasksMore, len(birthdays)-5))
		}
		lines = append(lines, "")
	}
	return strings.TrimSpace(strings.Join(lines, "\n"))
}
