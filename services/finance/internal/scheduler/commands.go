package scheduler

import (
	"context"
	"log/slog"
	"time"
)

const commandPurgeInterval = time.Hour

type CommandPurger interface {
	PurgeExpiredCommands(ctx context.Context) (int64, error)
}

func PurgeCommands(ctx context.Context, purger CommandPurger, log *slog.Logger) {
	ticker := time.NewTicker(commandPurgeInterval)
	defer ticker.Stop()
	for {
		tickCtx, cancel := context.WithTimeout(ctx, maxSchedulerTick)
		if _, err := purger.PurgeExpiredCommands(tickCtx); err != nil && ctx.Err() == nil {
			log.Error("purge expired commands", slog.String("error", err.Error()))
		}
		cancel()
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
