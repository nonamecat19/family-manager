package handler_test

import (
	"context"
	"testing"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
	"github.com/nnc/family-manager/services/finance/db"
	"github.com/nnc/family-manager/services/finance/internal/handler"
	"github.com/nnc/family-manager/services/finance/internal/projection"
	"github.com/nnc/family-manager/services/finance/internal/store"
)

func TestHungMemberLockHolderAnswersUnavailableAgainstPostgres(t *testing.T) {
	pool := memberRacePool(t)
	ctx := context.Background()
	st := store.New(pool)
	h := handler.New(handler.Options{Queries: st.Queries(), Tx: st})
	members := projection.NewMembers(st, nil)
	family, user := freshMember(t, pool)

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if err := db.New(pool).WithTx(tx).LockMember(ctx, db.LockMemberParams{
		FamilyID: pgconv.MustUUID(family), UserID: pgconv.MustUUID(user),
	}); err != nil {
		t.Fatal(err)
	}

	request := make(chan error, 1)
	go func() {
		_, err := h.ListMembers(tokenOf(family, user, 3), connect.NewRequest(&financev1.ListMembersRequest{}))
		request <- err
	}()
	payload, err := proto.Marshal(&familyv1.MemberRemovedEvent{FamilyId: family, UserId: user, Revision: 4})
	if err != nil {
		t.Fatal(err)
	}
	removal := make(chan error, 1)
	go func() {
		removal <- members.Handle(ctx, events.SubjectFamilyMemberRemoved, payload)
	}()

	select {
	case err := <-request:
		if got := connect.CodeOf(err); got != connect.CodeUnavailable {
			t.Fatalf("code = %v (%v), want unavailable", got, err)
		}
	case <-time.After(15 * time.Second):
		t.Fatal("the request is still waiting on the hung lock holder")
	}
	select {
	case err := <-removal:
		if !store.IsLockTimeout(err) {
			t.Fatalf("removal err = %v, want a lock timeout so the event is redelivered", err)
		}
	case <-time.After(15 * time.Second):
		t.Fatal("the projection is still waiting on the hung lock holder")
	}
	if err := tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}

	if err := members.Handle(ctx, events.SubjectFamilyMemberRemoved, payload); err != nil {
		t.Fatalf("redelivered removal: %v", err)
	}
	_, err = h.ListMembers(tokenOf(family, user, 3), connect.NewRequest(&financev1.ListMembersRequest{}))
	if connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatalf("after the removal err = %v, want failed_precondition", err)
	}
	if n := memberRows(t, pool, family, user); n != 0 {
		t.Fatalf("finance_members has %d row(s) for the removed member, want 0", n)
	}

	conn, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Release()
	var timeout string
	if err := conn.QueryRow(ctx, "SHOW lock_timeout").Scan(&timeout); err != nil {
		t.Fatal(err)
	}
	if timeout != "0" {
		t.Fatalf("pooled connection lock_timeout = %q, want the default", timeout)
	}
}

func TestMemberLockWaitsForAShortHolderAgainstPostgres(t *testing.T) {
	pool := memberRacePool(t)
	ctx := context.Background()
	st := store.New(pool)
	h := handler.New(handler.Options{Queries: st.Queries(), Tx: st})
	family, user := freshMember(t, pool)

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if err := db.New(pool).WithTx(tx).LockMember(ctx, db.LockMemberParams{
		FamilyID: pgconv.MustUUID(family), UserID: pgconv.MustUUID(user),
	}); err != nil {
		t.Fatal(err)
	}
	request := make(chan error, 1)
	go func() {
		_, err := h.ListMembers(tokenOf(family, user, 3), connect.NewRequest(&financev1.ListMembersRequest{}))
		request <- err
	}()
	time.Sleep(time.Second)
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-request:
		if err != nil {
			t.Fatalf("request after a short wait: %v", err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the request never finished")
	}
	if n := memberRows(t, pool, family, user); n != 1 {
		t.Fatalf("finance_members has %d row(s), want the caller added", n)
	}
}
