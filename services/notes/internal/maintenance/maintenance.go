package maintenance

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/services/notes/db"
)

const (
	TrashRetention       = 30 * 24 * time.Hour
	VersionRetention     = 90 * 24 * time.Hour
	VersionsAlwaysKept   = 20
	OperationsRemembered = 90 * 24 * time.Hour
	RemovalsRemembered   = 90 * 24 * time.Hour
	UnfinishedUploadKept = 24 * time.Hour
	UploadValid          = 10 * time.Minute

	HourlyInitialDelay = 2 * time.Minute
	HourlyDelay        = time.Hour
	DailyInitialDelay  = time.Minute
	DailyDelay         = 24 * time.Hour
)

type Pool interface {
	db.DBTX
	Begin(ctx context.Context) (pgx.Tx, error)
}

type Objects interface {
	Delete(ctx context.Context, key string) error
}

type Jobs struct {
	pool    Pool
	objects Objects
	log     *slog.Logger
	now     func() time.Time
}

type Options struct {
	Pool    Pool
	Objects Objects
	Log     *slog.Logger
	Now     func() time.Time
}

func New(opts Options) *Jobs {
	j := &Jobs{pool: opts.Pool, objects: opts.Objects, log: opts.Log, now: opts.Now}
	if j.log == nil {
		j.log = slog.Default()
	}
	if j.now == nil {
		j.now = time.Now
	}
	return j
}

func (j *Jobs) Run(ctx context.Context) {
	done := make(chan struct{}, 2)
	go func() {
		withFixedDelay(ctx, HourlyInitialDelay, HourlyDelay, j.runHourly)
		done <- struct{}{}
	}()
	go func() {
		withFixedDelay(ctx, DailyInitialDelay, DailyDelay, j.runDaily)
		done <- struct{}{}
	}()
	<-done
	<-done
}

func withFixedDelay(ctx context.Context, initial, delay time.Duration, job func(context.Context)) {
	timer := time.NewTimer(initial)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		job(ctx)
		timer.Reset(delay)
	}
}

func (j *Jobs) runHourly(ctx context.Context) {
	removed, err := j.Hourly(ctx)
	if err != nil {
		if ctx.Err() == nil {
			j.log.ErrorContext(ctx, "notes hourly maintenance failed", slog.String("error", err.Error()))
		}
		return
	}
	if removed > 0 {
		j.log.InfoContext(ctx, "removed purged or unfinished attachments", slog.Int("count", removed))
	}
}

func (j *Jobs) runDaily(ctx context.Context) {
	if err := j.Daily(ctx); err != nil && ctx.Err() == nil {
		j.log.ErrorContext(ctx, "notes daily maintenance failed", slog.String("error", err.Error()))
	}
}

func (j *Jobs) Hourly(ctx context.Context) (int, error) {
	return j.CleanUpAttachments(ctx)
}

func (j *Jobs) Daily(ctx context.Context) error {
	steps := []struct {
		what string
		run  func(context.Context) (int64, error)
	}{
		{"purged notes from the trash", j.PurgeExpired},
		{"pruned note versions", j.PruneVersions},
		{"forgot applied note operations", j.ForgetOldOperations},
		{"forgot old removal records", j.ForgetOldRemovals},
		{"pruned outbox events", j.PruneEvents},
	}
	for _, step := range steps {
		n, err := step.run(ctx)
		if err != nil {
			return fmt.Errorf("%s: %w", step.what, err)
		}
		if n > 0 {
			j.log.InfoContext(ctx, step.what, slog.Int64("count", n))
		}
	}
	return nil
}

func (j *Jobs) cutoff(age time.Duration) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: j.now().Add(-age), Valid: true}
}

func (j *Jobs) inTx(ctx context.Context, fn func(*db.Queries) (int64, error)) (int64, error) {
	var n int64
	err := pgx.BeginFunc(ctx, j.pool, func(tx pgx.Tx) error {
		var err error
		n, err = fn(db.New(tx))
		return err
	})
	if err != nil {
		return 0, err
	}
	return n, nil
}

func (j *Jobs) PurgeExpired(ctx context.Context) (int64, error) {
	cutoff := j.cutoff(TrashRetention)
	return j.inTx(ctx, func(q *db.Queries) (int64, error) {
		if err := q.DetachChildrenOfExpiredNotes(ctx, cutoff); err != nil {
			return 0, err
		}
		return q.PurgeExpiredNotes(ctx, cutoff)
	})
}

func (j *Jobs) PruneVersions(ctx context.Context) (int64, error) {
	return db.New(j.pool).PruneNoteVersions(ctx, db.PruneNoteVersionsParams{
		Cutoff: j.cutoff(VersionRetention), Kept: VersionsAlwaysKept,
	})
}

func (j *Jobs) ForgetOldOperations(ctx context.Context) (int64, error) {
	return db.New(j.pool).ForgetOldNoteOperations(ctx, j.cutoff(OperationsRemembered))
}

func (j *Jobs) ForgetOldRemovals(ctx context.Context) (int64, error) {
	cutoff := j.cutoff(RemovalsRemembered)
	return j.inTx(ctx, func(q *db.Queries) (int64, error) {
		n, err := q.ForgetOldRemovals(ctx, cutoff)
		if err != nil {
			return 0, err
		}
		return n, q.ForgetOrphanedChangeAudience(ctx)
	})
}

func (j *Jobs) PruneEvents(ctx context.Context) (int64, error) {
	return db.New(j.pool).PruneNoteEvents(ctx)
}

func (j *Jobs) CleanUpAttachments(ctx context.Context) (int, error) {
	if j.objects == nil {
		return 0, nil
	}
	q := db.New(j.pool)
	now := j.now()
	dead, err := q.ListDeadAttachments(ctx, pgtype.Timestamptz{Time: now.Add(-UnfinishedUploadKept), Valid: true})
	if err != nil {
		return 0, err
	}
	for _, attachment := range dead {
		if err := j.objects.Delete(ctx, attachment.ObjectKey); err != nil {
			return 0, fmt.Errorf("remove attachment object: %w", err)
		}
		if attachment.UploadKey != nil {
			if err := j.objects.Delete(ctx, *attachment.UploadKey); err != nil {
				return 0, fmt.Errorf("remove attachment upload: %w", err)
			}
		}
		if err := q.DeleteAttachmentRow(ctx, attachment.ID); err != nil {
			return 0, err
		}
	}
	finished, err := q.ListFinishedUploads(ctx, pgtype.Timestamptz{Time: now.Add(-2 * UploadValid), Valid: true})
	if err != nil {
		return 0, err
	}
	for _, attachment := range finished {
		if attachment.UploadKey == nil {
			continue
		}
		if err := j.objects.Delete(ctx, *attachment.UploadKey); err != nil {
			return 0, fmt.Errorf("remove finished upload: %w", err)
		}
		if err := q.ClearAttachmentUploadKey(ctx, attachment.ID); err != nil {
			return 0, err
		}
	}
	return len(dead), nil
}
