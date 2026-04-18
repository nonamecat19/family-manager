package schedule

import (
	"context"
	"errors"
	"log/slog"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/rpc"
	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/tasks/db"
)

type EventBus interface {
	PublishWithID(ctx context.Context, subject events.Subject, messageID string, msg proto.Message) error
}

type ReminderPoster interface {
	PostDueReminders(ctx context.Context) (int, error)
}

type Reminders struct {
	poster ReminderPoster
	every  time.Duration
	log    *slog.Logger
}

func NewReminders(poster ReminderPoster, every time.Duration, log *slog.Logger) *Reminders {
	return &Reminders{poster: poster, every: every, log: log}
}

func (s *Reminders) Run(ctx context.Context) {
	if s.every <= 0 {
		s.log.Info("reminder scheduler disabled")
		return
	}
	ticker := time.NewTicker(s.every)
	defer ticker.Stop()
	for {
		s.tick(ctx)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (s *Reminders) tick(parent context.Context) {
	ctx, cancel := context.WithTimeout(parent, min(s.every, maxSchedulerTick))
	defer cancel()
	posted, err := s.poster.PostDueReminders(ctx)
	if posted > 0 {
		s.log.Info("reminders posted", slog.Int("count", posted))
	}
	if err != nil {
		if ctx.Err() == nil {
			s.log.Error("post due reminders", slog.String("error", err.Error()))
		}
	}
}

const (
	maxSchedulerTick   = 30 * time.Second
	reminderBatch      = 100
	maxReminderBatches = 100
	reminderAckTimeout = 5 * time.Second
)

type reminderPoster struct {
	q   db.Querier
	bus EventBus
	now func() time.Time
	log *slog.Logger
}

func NewReminderPoster(q db.Querier, bus EventBus, now func() time.Time, log *slog.Logger) *reminderPoster {
	return &reminderPoster{q: q, bus: bus, now: now, log: log}
}

func (p *reminderPoster) PostDueReminders(ctx context.Context) (int, error) {
	now := p.now()
	failedIDs := map[pgtype.UUID]bool{}
	total := 0
	for range maxReminderBatches {
		posted, more, err := p.postBatch(ctx, now, failedIDs)
		total += posted
		if err != nil || !more {
			return total, err
		}
	}
	return total, nil
}

func (p *reminderPoster) postBatch(ctx context.Context, now time.Time, failedIDs map[pgtype.UUID]bool) (int, bool, error) {
	if err := ctx.Err(); err != nil {
		return 0, false, err
	}
	started := time.Now()
	rows, err := p.q.ListDueReminders(ctx, db.ListDueRemindersParams{
		Now:     pgconv.TimestampFrom(now),
		MaxRows: reminderBatch,
	})
	if err != nil {
		if ctx.Err() == nil {
			rpc.ObserveBatch(rpc.WorkerTasksReminders, started, 0, 0, err)
		}
		return 0, false, err
	}
	if len(rows) == 0 {
		rpc.ObserveOldestPending(rpc.WorkerTasksReminders, 0)
		return 0, false, nil
	}
	rpc.ObserveOldestPending(rpc.WorkerTasksReminders, now.Sub(rows[0].RemindAt.Time))

	var posted, failed, attempted int
	defer func() { rpc.ObserveBatch(rpc.WorkerTasksReminders, started, posted, failed, nil) }()
	for _, r := range rows {
		if failedIDs[r.ID] {
			continue
		}
		if err := ctx.Err(); err != nil {
			return posted, false, err
		}
		attempted++
		if err := p.postReminder(ctx, r); err != nil {
			p.log.ErrorContext(ctx, "post reminder",
				slog.String("error", err.Error()),
				slog.String("reminder_id", pgconv.UUIDString(r.ID)),
				slog.String("user_id", pgconv.UUIDString(r.UserID)),
			)
			failedIDs[r.ID] = true
			failed++
			continue
		}
		posted++
	}
	more := p.bus != nil && attempted > 0 && len(rows) == reminderBatch
	return posted, more, nil
}

func (p *reminderPoster) postReminder(ctx context.Context, r db.TaskReminder) error {
	kind := r.Kind
	var subject events.Subject
	var msg proto.Message

	switch kind {
	case "task_due":
		task, err := p.q.GetTask(ctx, db.GetTaskParams{ID: r.ItemID, FamilyID: r.FamilyID})
		if err != nil {
			return err
		}
		assignees, err := p.q.ListAssignees(ctx, db.ListAssigneesParams{
			FamilyID: r.FamilyID,
			TaskIds:  []pgtype.UUID{r.ItemID},
		})
		if err != nil {
			return err
		}
		var assigneeIDs []string
		for _, a := range assignees {
			assigneeIDs = append(assigneeIDs, pgconv.UUIDString(a.UserID))
		}

		subject = events.SubjectTasksTaskDue
		msg = &tasksv1.TaskDueEvent{
			FamilyId:        pgconv.UUIDString(r.FamilyID),
			TaskId:          pgconv.UUIDString(r.ItemID),
			Title:           task.Title,
			AssigneeUserIds: assigneeIDs,
			DueAt:           timestamppb.New(task.DueAt.Time),
			OccurredAt:      timestamppb.New(p.now()),
		}
	case "birthday":
		birthday, err := p.q.GetBirthday(ctx, db.GetBirthdayParams{ID: r.ItemID, FamilyID: r.FamilyID})
		if err != nil {
			return err
		}

		// Parse the occurrence key to get days_until
		// The occurrence format is "YYYY-MM-DD" or "YYYY-MM-DD-Nd"
		daysUntil := int32(0)
		nextOn := ""
		turningAge := int32(0)

		// TODO: properly parse occurrence and calculate days_until, turning_age
		// For now, use the occurrence as next_on
		nextOn = r.Occurrence

		subject = events.SubjectTasksBirthdayUpcoming
		msg = &tasksv1.BirthdayUpcomingEvent{
			FamilyId:   pgconv.UUIDString(r.FamilyID),
			BirthdayId: pgconv.UUIDString(r.ItemID),
			Name:       birthday.Name,
			NextOn:     nextOn,
			DaysUntil:  daysUntil,
			TurningAge: turningAge,
			OccurredAt: timestamppb.New(p.now()),
		}
	default:
		return errors.New("unknown reminder kind: " + kind)
	}

	if p.bus != nil {
		if err := p.bus.PublishWithID(ctx, subject, reminderEventID(r), msg); err != nil {
			return err
		}
	}

	ackCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), reminderAckTimeout)
	defer cancel()
	_, err := p.q.MarkReminderPushed(ackCtx, db.MarkReminderPushedParams{
		ID:       r.ID,
		FamilyID: r.FamilyID,
		UserID:   r.UserID,
		RemindAt: r.RemindAt,
	})
	return err
}

func reminderEventID(r db.TaskReminder) string {
	return pgconv.UUIDString(r.ID) + ":" + strconv.FormatInt(r.RemindAt.Time.UnixMicro(), 10)
}
