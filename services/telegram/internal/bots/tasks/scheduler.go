package tasks

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"time"

	"connectrpc.com/connect"

	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	tasksv1connect "github.com/nnc/family-manager/sdk/go/tasks/v1/tasksv1connect"
	"github.com/nnc/family-manager/services/telegram/internal/bot"
	"github.com/nnc/family-manager/services/telegram/internal/i18n"
	"github.com/nnc/family-manager/services/telegram/internal/runtime"
	"github.com/nnc/family-manager/services/telegram/internal/telegram"
	"github.com/nnc/family-manager/services/telegram/internal/session"
)

const (
	reminderCheckInterval = 1 * time.Minute
	digestHour            = 8
	digestMinute          = 0
)

type Scheduler struct {
	bot       *bot.Bot
	rpc       tasksv1connect.TasksServiceClient
	offsets   runtime.Offsets
	log       *slog.Logger
	mu        sync.Mutex
	started   bool
	stopCh    chan struct{}
	digestMu  sync.Mutex
	digestSent map[string]time.Time // chatID -> date sent
}

func NewScheduler(bot *bot.Bot, rpc tasksv1connect.TasksServiceClient, offsets runtime.Offsets, log *slog.Logger) *Scheduler {
	return &Scheduler{
		bot:        bot,
		rpc:        rpc,
		offsets:    offsets,
		log:        log.With(slog.String("component", "tasks_scheduler")),
		stopCh:     make(chan struct{}),
		digestSent: make(map[string]time.Time),
	}
}

func (s *Scheduler) Start(ctx context.Context) {
	s.mu.Lock()
	if s.started {
		s.mu.Unlock()
		return
	}
	s.started = true
	s.mu.Unlock()

	go s.runReminders(ctx)
	go s.runDigest(ctx)
}

func (s *Scheduler) Stop() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.started {
		return
	}
	close(s.stopCh)
	s.started = false
}

func (s *Scheduler) runReminders(ctx context.Context) {
	ticker := time.NewTicker(reminderCheckInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-s.stopCh:
			return
		case <-ticker.C:
			s.checkReminders(ctx)
		}
	}
}

func (s *Scheduler) runDigest(ctx context.Context) {
	now := time.Now()
	nextDigest := time.Date(now.Year(), now.Month(), now.Day(), digestHour, digestMinute, 0, 0, now.Location())
	if nextDigest.Before(now) {
		nextDigest = nextDigest.AddDate(0, 0, 1)
	}

	timer := time.NewTimer(time.Until(nextDigest))
	defer timer.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-s.stopCh:
			return
		case <-timer.C:
			s.sendDigest(ctx)
			nextDigest = nextDigest.AddDate(0, 0, 1)
			timer.Reset(time.Until(nextDigest))
		}
	}
}

func (s *Scheduler) checkReminders(ctx context.Context) {
	chats, err := s.offsets.ListLinkedChats(ctx)
	if err != nil {
		s.log.ErrorContext(ctx, "list chats for reminders", slog.String("error", err.Error()))
		return
	}

	for _, chatID := range chats {
		s.checkChatReminders(ctx, chatID)
	}
}

func (s *Scheduler) checkChatReminders(ctx context.Context, chatID int64) {
	sess, err := s.bot.Sessions().Session(ctx, chatID)
	if err != nil {
		return
	}

	req := connect.NewRequest(&tasksv1.ListMyDueRemindersRequest{})
	req.Header().Set("Authorization", "Bearer "+sess.AccessToken)

	res, err := s.rpc.ListMyDueReminders(ctx, req)
	if err != nil {
		s.log.DebugContext(ctx, "list due reminders", slog.Int64("chat_id", chatID), slog.String("error", err.Error()))
		return
	}

	reminders := res.Msg.GetReminders()
	if len(reminders) == 0 {
		return
	}

	locale := i18n.Match(sess.Locale)
	for _, r := range reminders {
		s.sendReminderToChat(ctx, chatID, sess, locale, r)
	}
}

func (s *Scheduler) sendReminderToChat(ctx context.Context, chatID int64, sess *session.Session, locale i18n.Locale, r *tasksv1.Reminder) {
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
		return
	}

	keyboard := telegram.InlineKeyboardMarkup{
		InlineKeyboard: [][]telegram.InlineKeyboardButton{
			{
				{Text: i18n.T(locale, i18n.TasksButtonDone), CallbackData: fmt.Sprintf("tack:%s", r.GetId())},
				{Text: i18n.T(locale, i18n.TasksButtonHour), CallbackData: fmt.Sprintf("tsnz:%s:1", r.GetId())},
				{Text: i18n.T(locale, i18n.TasksButtonTomorrow), CallbackData: fmt.Sprintf("tsnz:%s:2", r.GetId())},
			},
		},
	}

	text := bot.Lines(
		bot.Bold(i18n.T(locale, i18n.TasksReminderTitle)),
		"",
		fmt.Sprintf(i18n.T(locale, i18n.TasksReminderDue), bot.Esc(title), dueStr),
	)

	params := telegram.SendMessageParams{
		ChatID:             chatID,
		Text:               text,
		ParseMode:          "HTML",
		DisableLinkPreview: true,
		ReplyMarkup:        &keyboard,
	}

	if _, err := s.bot.API().SendMessage(ctx, params); err != nil {
		s.log.DebugContext(ctx, "send reminder", slog.Int64("chat_id", chatID), slog.String("error", err.Error()))
	}
}

func (s *Scheduler) sendDigest(ctx context.Context) {
	chats, err := s.offsets.ListLinkedChats(ctx)
	if err != nil {
		s.log.ErrorContext(ctx, "list chats for digest", slog.String("error", err.Error()))
		return
	}

	today := time.Now().Format(time.DateOnly)
	for _, chatID := range chats {
		s.sendDigestToChat(ctx, chatID, today)
	}
}

func (s *Scheduler) sendDigestToChat(ctx context.Context, chatID int64, today string) {
	s.digestMu.Lock()
	if sent, ok := s.digestSent[fmt.Sprintf("%d", chatID)]; ok && sent.Format(time.DateOnly) == today {
		s.digestMu.Unlock()
		return
	}
	s.digestMu.Unlock()

	sess, err := s.bot.Sessions().Session(ctx, chatID)
	if err != nil {
		return
	}

	req := connect.NewRequest(&tasksv1.GetDigestRequest{})
	req.Header().Set("Authorization", "Bearer "+sess.AccessToken)

	res, err := s.rpc.GetDigest(ctx, req)
	if err != nil {
		s.log.DebugContext(ctx, "get digest", slog.Int64("chat_id", chatID), slog.String("error", err.Error()))
		return
	}

	digest := res.Msg
	locale := i18n.Match(sess.Locale)

	var lines []string
	lines = append(lines, bot.Bold(fmt.Sprintf(i18n.T(locale, i18n.TasksDigestTitle), today)), "")

	hasContent := false

	if len(digest.GetToday()) > 0 {
		hasContent = true
		lines = append(lines, bot.Bold(i18n.T(locale, i18n.TasksToday)))
		for _, t := range digest.GetToday() {
			line := bot.Bold(bot.Esc(t.GetTitle()))
			if t.GetDueTime() != "" {
				line += " " + t.GetDueTime()[:5]
			}
			lines = append(lines, "  • "+line)
		}
		lines = append(lines, "")
	}

	if len(digest.GetOverdue()) > 0 {
		hasContent = true
		lines = append(lines, bot.Bold(i18n.T(locale, i18n.TasksOverdue)))
		for _, t := range digest.GetOverdue() {
			line := bot.Bold(bot.Esc(t.GetTitle()))
			if t.GetDueTime() != "" {
				line += " " + t.GetDueTime()[:5]
			} else {
				line += " " + t.GetDueOn()
			}
			lines = append(lines, "  • "+line)
		}
		lines = append(lines, "")
	}

	if len(digest.GetUpcomingBirthdays()) > 0 {
		hasContent = true
		lines = append(lines, bot.Bold(i18n.T(locale, i18n.TasksBirthdaysThisWeek)))
		for _, b := range digest.GetUpcomingBirthdays() {
			line := fmt.Sprintf("%s — %s (%s %d)",
				b.GetName(),
				b.GetNextOn(),
				i18n.T(locale, i18n.TasksBirthdayTurning),
				b.GetTurningAge())
			lines = append(lines, "  • "+line)
		}
		lines = append(lines, "")
	}

	if !hasContent {
		lines = append(lines, i18n.T(locale, i18n.TasksDigestEmpty))
	}

	keyboard := telegram.InlineKeyboardMarkup{
		InlineKeyboard: [][]telegram.InlineKeyboardButton{
			{
				{Text: i18n.T(locale, i18n.HelpTasksToday), CallbackData: "today"},
				{Text: i18n.T(locale, i18n.HelpTasksMine), CallbackData: "mine"},
			},
			{
				{Text: i18n.T(locale, i18n.Menu), CallbackData: "home"},
			},
		},
	}

	params := telegram.SendMessageParams{
		ChatID:             chatID,
		Text:               strings.Join(lines, "\n"),
		ParseMode:          "HTML",
		DisableLinkPreview: true,
		ReplyMarkup:        &keyboard,
	}

	if _, err := s.bot.API().SendMessage(ctx, params); err != nil {
		s.log.DebugContext(ctx, "send digest", slog.Int64("chat_id", chatID), slog.String("error", err.Error()))
		return
	}

	s.digestMu.Lock()
	s.digestSent[fmt.Sprintf("%d", chatID)] = time.Now()
	s.digestMu.Unlock()

	markReq := connect.NewRequest(&tasksv1.MarkDigestSentRequest{Date: today})
	markReq.Header().Set("Authorization", "Bearer "+sess.AccessToken)
	if _, err := s.rpc.MarkDigestSent(ctx, markReq); err != nil {
		s.log.DebugContext(ctx, "mark digest sent", slog.Int64("chat_id", chatID), slog.String("error", err.Error()))
	}
}