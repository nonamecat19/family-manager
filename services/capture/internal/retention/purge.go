package retention

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/nnc/family-manager/services/capture/db"
)

const (
	decidedRetention   = 90 * 24 * time.Hour
	unparsedRetention  = 90 * 24 * time.Hour
	pendingRetention   = 365 * 24 * time.Hour
	tombstoneRetention = 365 * 24 * time.Hour
	pageSize           = 500
)

type Member struct {
	FamilyID pgtype.UUID
	UserID   pgtype.UUID
}

type Querier interface {
	ListCapturedNotifications(context.Context, db.ListCapturedNotificationsParams) ([]db.CapturedNotification, error)
	GetSuggestionByNotification(context.Context, db.GetSuggestionByNotificationParams) (db.Suggestion, error)
	PurgeNotificationText(context.Context, db.PurgeNotificationTextParams) (int64, error)
	DeleteOldDeletedNotificationKeys(context.Context, db.DeleteOldDeletedNotificationKeysParams) (int64, error)
}

type MemberLister interface {
	ListRetentionMembers(context.Context) ([]Member, error)
}

type Options struct {
	Queries  Querier
	Members  MemberLister
	Interval time.Duration
	Now      func() time.Time
}

type Purger struct {
	queries  Querier
	members  MemberLister
	interval time.Duration
	now      func() time.Time
}

func New(opts Options) *Purger {
	now := opts.Now
	if now == nil {
		now = time.Now
	}
	return &Purger{
		queries:  opts.Queries,
		members:  opts.Members,
		interval: opts.Interval,
		now:      now,
	}
}

func (p *Purger) Run(ctx context.Context) error {
	if err := p.RunOnce(ctx); err != nil {
		return err
	}
	if p.interval <= 0 {
		return nil
	}
	ticker := time.NewTicker(p.interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
			if err := p.RunOnce(ctx); err != nil {
				return err
			}
		}
	}
}

func (p *Purger) RunOnce(ctx context.Context) error {
	members, err := p.members.ListRetentionMembers(ctx)
	if err != nil {
		return fmt.Errorf("capture retention: list members: %w", err)
	}
	now := p.now()
	for _, member := range members {
		if err := p.purgeMember(ctx, member, now); err != nil {
			return err
		}
	}
	return nil
}

func (p *Purger) purgeMember(ctx context.Context, member Member, now time.Time) error {
	cursor := db.ListCapturedNotificationsParams{
		FamilyID: member.FamilyID,
		UserID:   member.UserID,
		PageSize: pageSize,
	}
	for {
		notifications, err := p.queries.ListCapturedNotifications(ctx, cursor)
		if err != nil {
			return fmt.Errorf("capture retention: list notifications for member: %w", err)
		}
		if len(notifications) == 0 {
			break
		}
		for _, notification := range notifications {
			purge, err := p.shouldPurge(ctx, member, notification, now)
			if err != nil {
				return err
			}
			if !purge {
				continue
			}
			if _, err := p.queries.PurgeNotificationText(ctx, db.PurgeNotificationTextParams{
				ID: notification.ID, FamilyID: member.FamilyID, UserID: member.UserID,
			}); err != nil {
				return fmt.Errorf("capture retention: purge sealed notification text: %w", err)
			}
		}
		last := notifications[len(notifications)-1]
		cursor.CursorReceivedAt = last.ReceivedAt
		cursor.CursorID = last.ID
	}
	cutoff := now.Add(-tombstoneRetention).Add(time.Microsecond)
	if _, err := p.queries.DeleteOldDeletedNotificationKeys(ctx, db.DeleteOldDeletedNotificationKeysParams{
		FamilyID:  member.FamilyID,
		UserID:    member.UserID,
		DeletedAt: pgtype.Timestamptz{Time: cutoff, Valid: true},
	}); err != nil {
		return fmt.Errorf("capture retention: prune old tombstones: %w", err)
	}
	return nil
}

func (p *Purger) shouldPurge(ctx context.Context, member Member, notification db.CapturedNotification, now time.Time) (bool, error) {
	if notification.TitleSealed == nil && notification.TextSealed == nil {
		return false, nil
	}
	suggestion, err := p.queries.GetSuggestionByNotification(ctx, db.GetSuggestionByNotificationParams{
		NotificationID: notification.ID,
		FamilyID:       member.FamilyID,
		UserID:         member.UserID,
	})
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return false, fmt.Errorf("capture retention: get notification suggestion: %w", err)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return !notification.ReceivedAt.Time.After(now.Add(-unparsedRetention)), nil
	}
	if suggestion.Status == "pending" {
		return !notification.ReceivedAt.Time.After(now.Add(-pendingRetention)), nil
	}
	if suggestion.DecidedAt.Valid {
		return !suggestion.DecidedAt.Time.After(now.Add(-decidedRetention)), nil
	}
	return false, nil
}
