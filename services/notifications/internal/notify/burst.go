package notify

import (
	"context"
	"strconv"
	"strings"
	"time"

	"github.com/nnc/family-manager/libs/go/events"
)

const burstWindow = 5 * time.Minute

type burst struct {
	key string
	at  time.Time
}

func (n *Notifier) burstID(subject events.Subject, b *burst) string {
	at := b.at
	if at.Unix() <= 0 {
		at = n.now()
	}
	window := strconv.FormatInt(at.Unix()/int64(burstWindow/time.Second), 10)
	return EventID(subject, []byte(strings.Join([]string{"burst", b.key, window}, "\x00")))
}

func (n *Notifier) send(ctx context.Context, subject events.Subject, nt *notice, c *claim) error {
	if nt.burst == nil {
		return n.deliver(ctx, nt, c)
	}

	slot, err := n.claim(ctx, subject, n.burstID(subject, nt.burst))
	if err != nil || slot == nil {
		return err
	}
	if err := n.deliver(ctx, nt, c); err != nil {
		if c.accepted {
			slot.accept(ctx)
		} else {
			slot.release(ctx)
		}
		return err
	}
	slot.accept(ctx)
	return nil
}
