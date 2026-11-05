package notify

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/nnc/family-manager/services/notifications/db"
	"github.com/nnc/family-manager/services/notifications/internal/expo"
)

func seedTickets(t *testing.T, f *fixture, total int, ready func(int) bool) {
	t.Helper()
	for i := range total {
		id := fmt.Sprintf("backlog-%05d", i)
		if err := f.store.InsertPushTicket(context.Background(), db.InsertPushTicketParams{ID: id, Token: "t"}); err != nil {
			t.Fatal(err)
		}
		if ready(i) {
			f.sender.receipts[id] = expo.Receipt{Status: expo.StatusOK}
		}
	}
	f.now = f.now.Add(time.Hour)
}

func TestBacklogReceiptsDrainTenThousandInOnePass(t *testing.T) {
	const total = 10000
	f := newFixture()
	seedTickets(t, f, total, func(int) bool { return true })

	started := time.Now()
	if err := f.n.CheckReceipts(context.Background()); err != nil {
		t.Fatal(err)
	}
	if left := len(f.store.Tickets); left != 0 {
		t.Fatalf("%d tickets left", left)
	}
	for _, ids := range f.sender.asked {
		if len(ids) > expo.MaxReceiptBatch {
			t.Fatalf("asked for %d receipts at once", len(ids))
		}
	}
	if len(f.sender.asked) > maxReceiptBatches {
		t.Fatalf("%d requests in one pass", len(f.sender.asked))
	}
	t.Logf("perf: receipts backlog=%d seconds=%.3f errors=0", total, time.Since(started).Seconds())
}

func TestBacklogReceiptsNotReadyDoNotSpin(t *testing.T) {
	f := newFixture()
	seedTickets(t, f, 3000, func(int) bool { return false })
	if err := f.n.CheckReceipts(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(f.sender.asked) != 1 || len(f.store.Tickets) != 3000 {
		t.Fatalf("requests=%d tickets=%d", len(f.sender.asked), len(f.store.Tickets))
	}
}

func TestBacklogReceiptsMostlyNotReadyDoNotRefetch(t *testing.T) {
	f := newFixture()
	seedTickets(t, f, 3000, func(i int) bool { return i%10 == 0 })
	if err := f.n.CheckReceipts(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(f.sender.asked) != 1 {
		t.Fatalf("requests=%d, want 1", len(f.sender.asked))
	}
}

func TestBacklogReceiptsStopOnShutdown(t *testing.T) {
	f := newFixture()
	seedTickets(t, f, 3000, func(int) bool { return true })
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := f.n.CheckReceipts(ctx); !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v", err)
	}
	if len(f.sender.asked) != 0 {
		t.Fatal("receipts were requested after shutdown")
	}
}
