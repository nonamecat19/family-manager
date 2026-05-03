package notify

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/rpc"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	recipesv1 "github.com/nnc/family-manager/sdk/go/recipes/v1"
	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/notifications/db"
	"github.com/nnc/family-manager/services/notifications/internal/expo"
	"github.com/nnc/family-manager/services/notifications/internal/i18n"
	"github.com/nnc/family-manager/services/notifications/internal/topics"
)

const (
	receiptRetention   = 24 * time.Hour
	processedRetention = 60 * 24 * time.Hour
	handleTimeout      = 45 * time.Second
	claimTimeout       = 60 * time.Second
	heartbeat          = 10 * time.Second
	statusDone         = "done"
	maxReceiptBatches  = 10
)

var errInFlight = errors.New("event is being handled by another delivery")

var Subjects = []events.Subject{
	events.SubjectFamilyMemberJoined,
	events.SubjectFamilyMemberRemoved,
	events.SubjectFinanceBudgetExceeded,
	events.SubjectRecipesRecipeCreated,
	events.SubjectTasksTaskAssigned,
	events.SubjectTasksTaskDue,
	events.SubjectTasksBirthdayUpcoming,
	events.SubjectNotesNoteShared,
	events.SubjectNotesCommentAdded,
}

type Bus interface {
	SubscribeWith(
		ctx context.Context, subject events.Subject, durable string, h events.Handler, opts events.SubscribeOptions,
	) (func(), error)
}

type Sender interface {
	Send(ctx context.Context, msgs []expo.Message) ([]expo.Ticket, error)
	Receipts(ctx context.Context, ids []string) (map[string]expo.Receipt, error)
}

type Families interface {
	FamilyOf(ctx context.Context, userID string) (string, error)
}

type Options struct {
	Queries      db.Querier
	Sender       Sender
	Families     Families
	Settings     Settings
	Log          *slog.Logger
	Now          func() time.Time
	ReceiptDelay time.Duration
}

type Notifier struct {
	q            db.Querier
	sender       Sender
	families     Families
	settings     Settings
	log          *slog.Logger
	now          func() time.Time
	receiptDelay time.Duration
}

func New(opts Options) *Notifier {
	n := &Notifier{
		q:            opts.Queries,
		sender:       opts.Sender,
		families:     opts.Families,
		settings:     opts.Settings,
		log:          opts.Log,
		now:          opts.Now,
		receiptDelay: opts.ReceiptDelay,
	}
	if n.log == nil {
		n.log = slog.Default()
	}
	if n.now == nil {
		n.now = time.Now
	}
	if n.receiptDelay == 0 {
		n.receiptDelay = 15 * time.Minute
	}
	return n
}

func (n *Notifier) Subscribe(ctx context.Context, bus Bus) (func(), error) {
	var stops []func()
	stopAll := func() {
		var wg sync.WaitGroup
		for _, stop := range stops {
			wg.Go(stop)
		}
		wg.Wait()
	}
	for _, subject := range Subjects {
		durable := "notifications-" + strings.ReplaceAll(string(subject), ".", "-")
		stop, err := bus.SubscribeWith(ctx, subject, durable, n.Handle,
			events.SubscribeOptions{Heartbeat: heartbeat})
		if err != nil {
			stopAll()
			return nil, err
		}
		stops = append(stops, stop)
	}
	return stopAll, nil
}

func EventID(subject events.Subject, payload []byte) string {
	sum := sha256.New()
	sum.Write([]byte(subject))
	sum.Write([]byte{0})
	sum.Write(payload)
	return hex.EncodeToString(sum.Sum(nil))
}

type notice struct {
	topic    string
	text     text
	data     map[string]string
	familyID string
	userID   string
	userIDs  []string
	except   string
	burst    *burst
}

type claim struct {
	n         *Notifier
	id        string
	accepted  bool
	completed bool
}

func (n *Notifier) claim(ctx context.Context, subject events.Subject, id string) (*claim, error) {
	rows, err := n.q.ClaimEvent(ctx, db.ClaimEventParams{
		EventID: id, Subject: string(subject),
		StaleAfterSeconds: claimTimeout.Seconds(),
	})
	if err != nil {
		return nil, fmt.Errorf("claim event: %w", err)
	}
	if rows > 0 {
		return &claim{n: n, id: id}, nil
	}
	status, err := n.q.EventStatus(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, errInFlight
	}
	if err != nil {
		return nil, fmt.Errorf("event status: %w", err)
	}
	if status == statusDone {
		return nil, nil
	}
	return nil, errInFlight
}

func (c *claim) accept(ctx context.Context) {
	c.accepted = true
	if err := c.complete(ctx); err != nil {
		c.n.log.ErrorContext(ctx, "could not record an accepted delivery",
			slog.String("event_id", c.id), slog.String("error", err.Error()))
	}
}

func (c *claim) complete(ctx context.Context) error {
	if c.completed {
		return nil
	}
	if err := c.n.q.CompleteEvent(context.WithoutCancel(ctx), c.id); err != nil {
		return fmt.Errorf("complete event: %w", err)
	}
	c.completed = true
	return nil
}

func (c *claim) release(ctx context.Context) {
	if err := c.n.q.ReleaseEvent(context.WithoutCancel(ctx), c.id); err != nil {
		c.n.log.WarnContext(ctx, "could not release an event claim; it expires on its own",
			slog.String("event_id", c.id), slog.String("error", err.Error()))
	}
}

func (n *Notifier) Handle(ctx context.Context, subject events.Subject, payload []byte) error {
	ctx, cancel := context.WithTimeout(ctx, handleTimeout)
	defer cancel()

	c, err := n.claim(ctx, subject, EventID(subject, payload))
	if err != nil || c == nil {
		return err
	}

	nt, err := n.interpret(ctx, subject, payload)
	if err == nil && nt != nil {
		err = n.send(ctx, subject, nt, c)
	}
	if err != nil {
		if !c.accepted {
			c.release(ctx)
			return err
		}
		n.log.ErrorContext(ctx, "delivery failed after expo accepted part of it; not retried",
			slog.String("subject", string(subject)), slog.String("error", err.Error()))
	}

	if err := c.complete(ctx); err != nil {
		if c.accepted {
			n.log.ErrorContext(ctx, "could not record an accepted delivery",
				slog.String("event_id", c.id), slog.String("error", err.Error()))
			return nil
		}
		c.release(ctx)
		return err
	}
	return nil
}

func (n *Notifier) interpret(ctx context.Context, subject events.Subject, payload []byte) (*notice, error) {
	switch subject {
	case events.SubjectFamilyMemberJoined:
		var ev familyv1.MemberJoinedEvent
		if !n.decode(ctx, subject, payload, &ev) {
			return nil, nil
		}
		return n.memberJoined(ctx, &ev)
	case events.SubjectFamilyMemberRemoved:
		var ev familyv1.MemberRemovedEvent
		if !n.decode(ctx, subject, payload, &ev) {
			return nil, nil
		}
		return n.memberRemoved(ctx, &ev)
	case events.SubjectFinanceBudgetExceeded:
		var ev financev1.BudgetExceededEvent
		if !n.decode(ctx, subject, payload, &ev) {
			return nil, nil
		}
		return budgetExceeded(&ev), nil
	case events.SubjectRecipesRecipeCreated:
		var ev recipesv1.RecipeCreatedEvent
		if !n.decode(ctx, subject, payload, &ev) {
			return nil, nil
		}
		return recipeCreated(&ev), nil
	case events.SubjectTasksTaskAssigned:
		var ev tasksv1.TaskAssignedEvent
		if !n.decode(ctx, subject, payload, &ev) {
			return nil, nil
		}
		return n.taskAssigned(ctx, &ev)
	case events.SubjectTasksTaskDue:
		var ev tasksv1.TaskDueEvent
		if !n.decode(ctx, subject, payload, &ev) {
			return nil, nil
		}
		return n.taskDue(ctx, &ev)
	case events.SubjectTasksBirthdayUpcoming:
		var ev tasksv1.BirthdayUpcomingEvent
		if !n.decode(ctx, subject, payload, &ev) {
			return nil, nil
		}
		return n.birthdayUpcoming(ctx, &ev)
	case events.SubjectNotesNoteShared:
		var ev notesv1.NoteSharedEvent
		if !n.decode(ctx, subject, payload, &ev) {
			return nil, nil
		}
		return n.noteShared(ctx, &ev), nil
	case events.SubjectNotesCommentAdded:
		var ev notesv1.CommentAddedEvent
		if !n.decode(ctx, subject, payload, &ev) {
			return nil, nil
		}
		return n.commentAdded(ctx, &ev), nil
	default:
		return nil, nil
	}
}

func (n *Notifier) decode(ctx context.Context, subject events.Subject, payload []byte, msg proto.Message) bool {
	if err := proto.Unmarshal(payload, msg); err != nil {
		n.log.ErrorContext(ctx, "bad event payload",
			slog.String("subject", string(subject)), slog.String("error", err.Error()))
		return false
	}
	return true
}

func (n *Notifier) memberJoined(ctx context.Context, ev *familyv1.MemberJoinedEvent) (*notice, error) {
	familyID, userID, ok := uuids(ev.GetFamilyId(), ev.GetUserId())
	if !ok {
		n.log.ErrorContext(ctx, "member joined: ids are not uuids")
		return nil, nil
	}
	if ev.GetRevision() < 0 {
		n.log.ErrorContext(ctx, "member joined: revision is negative", slog.Int64("revision", ev.GetRevision()))
		return nil, nil
	}
	accepted, err := n.q.ApplyUserFamilyRevision(ctx, db.ApplyUserFamilyRevisionParams{
		FamilyID: familyID, UserID: userID, Revision: ev.GetRevision(), Removed: false,
	})
	if err != nil {
		return nil, fmt.Errorf("apply member join: %w", err)
	}
	if accepted == nil || !*accepted {
		return nil, nil
	}
	return &notice{
		topic:    topics.FamilyMemberJoined,
		text:     plain(i18n.MemberJoinedTitle, i18n.MemberJoinedBody),
		data:     map[string]string{"family_id": ev.GetFamilyId(), "user_id": ev.GetUserId()},
		familyID: ev.GetFamilyId(),
		except:   ev.GetUserId(),
	}, nil
}

func (n *Notifier) memberRemoved(ctx context.Context, ev *familyv1.MemberRemovedEvent) (*notice, error) {
	familyID, userID, ok := uuids(ev.GetFamilyId(), ev.GetUserId())
	if !ok {
		n.log.ErrorContext(ctx, "member removed: ids are not uuids")
		return nil, nil
	}
	if ev.GetRevision() < 0 {
		n.log.ErrorContext(ctx, "member removed: revision is negative", slog.Int64("revision", ev.GetRevision()))
		return nil, nil
	}
	accepted, err := n.q.ApplyUserFamilyRevision(ctx, db.ApplyUserFamilyRevisionParams{
		FamilyID: familyID, UserID: userID, Revision: ev.GetRevision(), Removed: true,
	})
	if err != nil {
		return nil, fmt.Errorf("apply member removal: %w", err)
	}
	if accepted == nil || !*accepted {
		return nil, nil
	}
	by := ev.GetRemovedByUserId()
	if by == "" || by == ev.GetUserId() {
		return nil, nil
	}
	return &notice{
		topic:  topics.FamilyMemberRemoved,
		text:   plain(i18n.MemberRemovedTitle, i18n.MemberRemovedBody),
		data:   map[string]string{"family_id": ev.GetFamilyId()},
		userID: ev.GetUserId(),
	}, nil
}

func budgetExceeded(ev *financev1.BudgetExceededEvent) *notice {
	return &notice{
		topic: topics.FinanceBudgetExceeded,
		text: func(r reader) (string, string) {
			title := r.locale.T(i18n.BudgetExceededTitle)
			spent, limit := r.money(ev.GetSpent()), r.money(ev.GetLimit())
			if share := ev.GetShare(); share > 0 {
				return title, r.locale.T(i18n.BudgetExceededShare, spent, limit, r.locale.Percent(share))
			}
			return title, r.locale.T(i18n.BudgetExceededBody, spent, limit)
		},
		data:     map[string]string{"family_id": ev.GetFamilyId(), "budget_id": ev.GetBudgetId()},
		familyID: ev.GetFamilyId(),
	}
}

func recipeCreated(ev *recipesv1.RecipeCreatedEvent) *notice {
	return &notice{
		topic:    topics.RecipesRecipeCreated,
		text:     plain(i18n.RecipeCreatedTitle, i18n.RecipeCreatedBody),
		data:     map[string]string{"family_id": ev.GetFamilyId(), "recipe_id": ev.GetRecipeId()},
		familyID: ev.GetFamilyId(),
		except:   ev.GetAuthorUserId(),
	}
}

func (n *Notifier) taskAssigned(ctx context.Context, ev *tasksv1.TaskAssignedEvent) (*notice, error) {
	familyID := ev.GetFamilyId()
	assignees := ev.GetAssigneeUserIds()
	if len(assignees) == 0 {
		return nil, nil
	}
	return &notice{
		topic:    topics.TasksTaskAssigned,
		text:     plain(i18n.TaskAssignedTitle, i18n.TaskAssignedBody, ev.GetTitle()),
		data:     map[string]string{"family_id": familyID, "task_id": ev.GetTaskId()},
		familyID: familyID,
		userIDs:  assignees,
	}, nil
}

func (n *Notifier) taskDue(ctx context.Context, ev *tasksv1.TaskDueEvent) (*notice, error) {
	familyID := ev.GetFamilyId()
	assignees := ev.GetAssigneeUserIds()
	if len(assignees) == 0 {
		return nil, nil
	}
	return &notice{
		topic: topics.TasksTaskDue,
		text: func(r reader) (string, string) {
			due := r.locale.DateTime(ev.GetDueAt().AsTime(), r.zone)
			return r.locale.T(i18n.TaskDueTitle), r.locale.T(i18n.TaskDueBody, ev.GetTitle(), due)
		},
		data:     map[string]string{"family_id": familyID, "task_id": ev.GetTaskId()},
		familyID: familyID,
		userIDs:  assignees,
	}, nil
}

func (n *Notifier) birthdayUpcoming(ctx context.Context, ev *tasksv1.BirthdayUpcomingEvent) (*notice, error) {
	familyID := ev.GetFamilyId()
	return &notice{
		topic:    topics.TasksBirthdayUpcoming,
		text:     plain(i18n.BirthdayTitle, i18n.BirthdayBody, ev.GetName()),
		data:     map[string]string{"family_id": familyID, "birthday_id": ev.GetBirthdayId()},
		familyID: familyID,
	}, nil
}

func (n *Notifier) deliver(ctx context.Context, nt *notice, c *claim) error {
	tokens, err := n.recipients(ctx, nt)
	if err != nil {
		return err
	}
	tokens, err = n.unmuted(ctx, nt.topic, tokens)
	if err != nil {
		return err
	}
	tokens = route(nt.topic, tokens)
	if len(tokens) == 0 {
		return nil
	}

	data := map[string]string{"topic": nt.topic}
	for k, v := range nt.data {
		data[k] = v
	}

	var dead deadTokens
	readers := map[string]reader{}
	for start := 0; start < len(tokens); start += expo.MaxBatch {
		chunk := tokens[start:min(start+expo.MaxBatch, len(tokens))]
		msgs := make([]expo.Message, len(chunk))
		for i, t := range chunk {
			user := pgconv.UUIDString(t.UserID)
			r, ok := readers[user]
			if !ok {
				r = n.readerOf(ctx, user)
				readers[user] = r
			}
			title, body := nt.text(r)
			msgs[i] = expo.Message{To: t.Token, Title: title, Body: body, Data: data, Sound: "default"}
		}
		sentAt, err := n.q.CurrentTime(ctx)
		if err != nil {
			return errors.Join(fmt.Errorf("current time: %w", err), n.dropDead(ctx, dead))
		}
		tickets, err := n.sender.Send(ctx, msgs)
		if err != nil {
			return errors.Join(fmt.Errorf("send push: %w", err), n.dropDead(ctx, dead))
		}
		c.accept(ctx)
		for i, ticket := range tickets {
			if i >= len(chunk) {
				break
			}
			switch {
			case ticket.Status == expo.StatusOK && ticket.ID != "":
				if err := n.q.InsertPushTicket(ctx, db.InsertPushTicketParams{
					ID: ticket.ID, Token: chunk[i].Token,
				}); err != nil {
					return errors.Join(fmt.Errorf("insert push ticket: %w", err), n.dropDead(ctx, dead))
				}
			case ticket.Error == expo.DeviceNotRegistered:
				dead.add(chunk[i].Token, sentAt)
			case ticket.Status == expo.StatusError:
				n.log.WarnContext(ctx, "push rejected",
					slog.String("topic", nt.topic), slog.String("error", ticket.Error),
					slog.String("message", ticket.Message))
			}
		}
	}

	return n.dropDead(ctx, dead)
}

type deadTokens struct {
	tokens []string
	sentAt []pgtype.Timestamptz
}

func (d *deadTokens) add(token string, sentAt pgtype.Timestamptz) {
	d.tokens = append(d.tokens, token)
	d.sentAt = append(d.sentAt, sentAt)
}

func (n *Notifier) dropDead(ctx context.Context, dead deadTokens) error {
	if len(dead.tokens) == 0 {
		return nil
	}
	count, err := n.q.DeleteDeadPushTokens(ctx, db.DeleteDeadPushTokensParams{
		Tokens: dead.tokens, SentAt: dead.sentAt,
	})
	if err != nil {
		return fmt.Errorf("delete dead tokens: %w", err)
	}
	n.log.InfoContext(ctx, "dropped unregistered push tokens", slog.Int64("count", count))
	return nil
}

func (n *Notifier) recipients(ctx context.Context, nt *notice) ([]db.PushToken, error) {
	if nt.userID != "" {
		userID, err := pgconv.UUID(nt.userID)
		if err != nil {
			return nil, nil
		}
		tokens, err := n.q.ListUserPushTokens(ctx, userID)
		if err != nil {
			return nil, fmt.Errorf("list user push tokens: %w", err)
		}
		return tokens, nil
	}

	familyID, err := pgconv.UUID(nt.familyID)
	if err != nil {
		return nil, nil
	}
	rows, err := n.q.ListFamilyPushTokens(ctx, familyID)
	if err != nil {
		return nil, fmt.Errorf("list family push tokens: %w", err)
	}

	var out []db.PushToken
	verified := map[string]bool{}
	targeted := make(map[string]struct{}, len(nt.userIDs))
	for _, userID := range nt.userIDs {
		id, err := pgconv.UUID(userID)
		if err == nil {
			targeted[pgconv.UUIDString(id)] = struct{}{}
		}
	}
	for _, t := range rows {
		user := pgconv.UUIDString(t.UserID)
		if len(nt.userIDs) > 0 {
			if _, ok := targeted[user]; !ok {
				continue
			}
		}
		if user == nt.except {
			continue
		}
		member, seen := verified[user]
		if !seen {
			member, err = n.stillMember(ctx, t.UserID, nt.familyID)
			if err != nil {
				return nil, err
			}
			verified[user] = member
		}
		if member {
			out = append(out, t)
		}
	}
	return out, nil
}

func (n *Notifier) stillMember(ctx context.Context, userID pgtype.UUID, familyID string) (bool, error) {
	actual, err := n.families.FamilyOf(ctx, pgconv.UUIDString(userID))
	if err != nil {
		return false, fmt.Errorf("family of user: %w", err)
	}
	if actual == familyID {
		return true, nil
	}
	if actual == "" {
		family, _ := pgconv.UUID(familyID)
		err = n.q.ClearUserFamily(ctx, db.ClearUserFamilyParams{UserID: userID, FamilyID: family})
	} else if family, perr := pgconv.UUID(actual); perr == nil {
		err = n.q.SetUserFamily(ctx, db.SetUserFamilyParams{UserID: userID, FamilyID: family})
	}
	if err != nil {
		return false, fmt.Errorf("correct user family: %w", err)
	}
	return false, nil
}

func (n *Notifier) unmuted(ctx context.Context, topic string, tokens []db.PushToken) ([]db.PushToken, error) {
	if len(tokens) == 0 {
		return nil, nil
	}
	seen := map[string]bool{}
	var users []pgtype.UUID
	for _, t := range tokens {
		if key := pgconv.UUIDString(t.UserID); !seen[key] {
			seen[key] = true
			users = append(users, t.UserID)
		}
	}
	rows, err := n.q.ListMutesForUsers(ctx, users)
	if err != nil {
		return nil, fmt.Errorf("list mutes: %w", err)
	}
	mutes := map[string]map[string]bool{}
	for _, r := range rows {
		key := pgconv.UUIDString(r.UserID)
		if mutes[key] == nil {
			mutes[key] = map[string]bool{}
		}
		mutes[key][r.Topic] = true
	}

	out := tokens[:0:0]
	for _, t := range tokens {
		if !topics.Muted(mutes[pgconv.UUIDString(t.UserID)], topic) {
			out = append(out, t)
		}
	}
	return out, nil
}

var appRank = map[string]int{"finance": 0, "recipes": 1, "notes": 2, "tasks": 3}

func route(topic string, tokens []db.PushToken) []db.PushToken {
	domain := topics.Domain(topic)
	if _, isApp := appRank[domain]; isApp {
		out := tokens[:0:0]
		for _, t := range tokens {
			if t.App == domain {
				out = append(out, t)
			}
		}
		return out
	}

	best := map[string]int{}
	var out []db.PushToken
	for _, t := range tokens {
		device := t.DeviceID
		if device == "" {
			device = t.Token
		}
		key := pgconv.UUIDString(t.UserID) + "|" + device
		i, ok := best[key]
		if !ok {
			best[key] = len(out)
			out = append(out, t)
			continue
		}
		if appRank[t.App] < appRank[out[i].App] {
			out[i] = t
		}
	}
	return out
}

func (n *Notifier) CheckReceipts(ctx context.Context) error {
	now := n.now()
	for range maxReceiptBatches {
		if err := ctx.Err(); err != nil {
			return err
		}
		started := time.Now()
		read, removed, err := n.checkReceiptBatch(ctx, now)
		if ctx.Err() == nil {
			rpc.ObserveBatch(rpc.WorkerNotificationReceipts, started, removed, 0, err)
		}
		if err != nil || read < expo.MaxReceiptBatch || removed*2 < read {
			return err
		}
	}
	return nil
}

func (n *Notifier) checkReceiptBatch(ctx context.Context, now time.Time) (int, int, error) {
	due, err := n.q.ListDuePushTickets(ctx, db.ListDuePushTicketsParams{
		CreatedAt: pgconv.TimestampFrom(now.Add(-n.receiptDelay)),
		Limit:     expo.MaxReceiptBatch,
	})
	if err != nil {
		return 0, 0, fmt.Errorf("list due tickets: %w", err)
	}
	if len(due) == 0 {
		rpc.ObserveOldestPending(rpc.WorkerNotificationReceipts, 0)
		return 0, 0, nil
	}
	if due[0].CreatedAt.Valid {
		rpc.ObserveOldestPending(rpc.WorkerNotificationReceipts, now.Sub(due[0].CreatedAt.Time))
	}

	ids := make([]string, len(due))
	for i, t := range due {
		ids[i] = t.ID
	}
	receipts, err := n.sender.Receipts(ctx, ids)
	if err != nil {
		return 0, 0, fmt.Errorf("fetch receipts: %w", err)
	}

	var done []string
	var dead deadTokens
	for _, t := range due {
		r, ok := receipts[t.ID]
		if !ok {
			if t.CreatedAt.Valid && now.Sub(t.CreatedAt.Time) > receiptRetention {
				done = append(done, t.ID)
			}
			continue
		}
		done = append(done, t.ID)
		if r.Status != expo.StatusError {
			continue
		}
		if r.Error == expo.DeviceNotRegistered {
			dead.add(t.Token, t.CreatedAt)
			continue
		}
		n.log.WarnContext(ctx, "push receipt error",
			slog.String("error", r.Error), slog.String("message", r.Message))
	}

	if err := n.dropDead(ctx, dead); err != nil {
		return 0, 0, err
	}
	if len(done) > 0 {
		if err := n.q.DeletePushTickets(ctx, done); err != nil {
			return 0, 0, fmt.Errorf("delete tickets: %w", err)
		}
	}
	return len(due), len(done), nil
}

func (n *Notifier) Prune(ctx context.Context) error {
	if _, err := n.q.PruneProcessedEvents(ctx,
		pgconv.TimestampFrom(n.now().Add(-processedRetention))); err != nil {
		return fmt.Errorf("prune processed events: %w", err)
	}
	return nil
}

func (n *Notifier) RunReceipts(ctx context.Context, interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := n.CheckReceipts(ctx); err != nil && !errors.Is(err, context.Canceled) {
				n.log.WarnContext(ctx, "receipt check failed", slog.String("error", err.Error()))
			}
			if err := n.Prune(ctx); err != nil && !errors.Is(err, context.Canceled) {
				n.log.WarnContext(ctx, "prune failed", slog.String("error", err.Error()))
			}
		}
	}
}

func uuids(familyID, userID string) (pgtype.UUID, pgtype.UUID, bool) {
	f, err := pgconv.UUID(familyID)
	if err != nil {
		return pgtype.UUID{}, pgtype.UUID{}, false
	}
	u, err := pgconv.UUID(userID)
	if err != nil {
		return pgtype.UUID{}, pgtype.UUID{}, false
	}
	return f, u, true
}
