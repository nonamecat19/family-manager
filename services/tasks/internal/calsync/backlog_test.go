package calsync

import (
	"encoding/binary"
	"log/slog"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
)

func TestBacklogCalendarRetryQueueIsBounded(t *testing.T) {
	p := NewPusher(Options{Log: slog.New(slog.DiscardHandler)})
	at := func(i int) item {
		id := pgtype.UUID{Valid: true}
		binary.BigEndian.PutUint64(id.Bytes[8:], uint64(i+1))
		return item{kind: KindTask, familyID: id, itemID: id}
	}
	for i := range maxPendingRetries + 100 {
		p.enqueueRetry(at(i), false)
	}
	p.enqueueRetry(at(0), true)
	if len(p.order) != maxPendingRetries || len(p.retries) != maxPendingRetries {
		t.Fatalf("order=%d retries=%d, want %d", len(p.order), len(p.retries), maxPendingRetries)
	}
	if !p.retries[itemKey(at(0))].restore {
		t.Fatal("a queued item must still accept updates when the queue is full")
	}
}
