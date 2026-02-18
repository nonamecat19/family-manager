package events

import (
	"context"
	"log/slog"
	"sync"
	"time"
)

const maxSubscribeWait = 30 * time.Second

func SubscribeEventually(
	ctx context.Context, log *slog.Logger, subscribe func(context.Context) (func(), error),
) (stop func()) {
	if log == nil {
		log = slog.Default()
	}
	retryCtx, cancel := context.WithCancel(ctx)
	result := make(chan func(), 1)
	go func() {
		wait := time.Second
		for {
			unsubscribe, err := subscribe(retryCtx)
			if err == nil {
				result <- unsubscribe
				return
			}
			if retryCtx.Err() == nil {
				log.WarnContext(retryCtx, "not subscribed, retrying", slog.String("error", err.Error()))
			}
			select {
			case <-retryCtx.Done():
				result <- nil
				return
			case <-time.After(wait):
			}
			wait = min(wait*2, maxSubscribeWait)
		}
	}()
	return sync.OnceFunc(func() {
		cancel()
		if unsubscribe := <-result; unsubscribe != nil {
			unsubscribe()
		}
	})
}
