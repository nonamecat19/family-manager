package members

import (
	"context"
	"sync"
	"testing"

	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/tasks/db"
)

const testFamily = "00000000-0000-4000-8000-000000000001"
const testUser = "00000000-0000-4000-8000-000000000002"

type memoryStore struct {
	db.Querier
	mu       sync.Mutex
	state    db.MembershipState
	known    int64
	assignee int64
	reminder int64
	events   map[string]string
}

func newMemoryStore() *memoryStore {
	return &memoryStore{events: map[string]string{}, state: db.MembershipState{FamilyID: pgconv.MustUUID(testFamily), UserID: pgconv.MustUUID(testUser), Active: true, Generation: 1, Revision: 1}, known: 1, assignee: 1, reminder: 1}
}
func (s *memoryStore) InTx(_ context.Context, fn func(db.Querier) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return fn(s)
}
func (s *memoryStore) ClaimEvent(_ context.Context, arg db.ClaimEventParams) (int64, error) {
	if s.events[arg.EventID] == "done" || s.events[arg.EventID] == "claimed" {
		return 0, nil
	}
	s.events[arg.EventID] = "claimed"
	return 1, nil
}
func (s *memoryStore) EventStatus(_ context.Context, id string) (string, error) {
	return s.events[id], nil
}
func (s *memoryStore) ReleaseEvent(_ context.Context, id string) error {
	delete(s.events, id)
	return nil
}
func (s *memoryStore) EnsureMembershipState(_ context.Context, _ db.EnsureMembershipStateParams) error {
	return nil
}
func (s *memoryStore) GetMembershipStateForUpdate(_ context.Context, _ db.GetMembershipStateForUpdateParams) (db.MembershipState, error) {
	return s.state, nil
}
func (s *memoryStore) UpdateMembershipState(_ context.Context, arg db.UpdateMembershipStateParams) error {
	s.state.Revision, s.state.Generation, s.state.Active = arg.Revision, arg.Generation, arg.Active
	return nil
}
func (s *memoryStore) UpsertKnownMemberGeneration(_ context.Context, arg db.UpsertKnownMemberGenerationParams) error {
	s.known = arg.MembershipGeneration
	return nil
}
func (s *memoryStore) DeleteKnownMemberGeneration(_ context.Context, arg db.DeleteKnownMemberGenerationParams) error {
	if s.known == arg.MembershipGeneration {
		s.known = -1
	}
	return nil
}
func (s *memoryStore) DeleteTaskAssigneesGeneration(_ context.Context, arg db.DeleteTaskAssigneesGenerationParams) error {
	if s.assignee == arg.MembershipGeneration {
		s.assignee = -1
	}
	return nil
}
func (s *memoryStore) DeletePendingRemindersGeneration(_ context.Context, arg db.DeletePendingRemindersGenerationParams) error {
	if s.reminder == arg.MembershipGeneration {
		s.reminder = -1
	}
	return nil
}
func (s *memoryStore) DeleteDigestSendsGeneration(context.Context, db.DeleteDigestSendsGenerationParams) error {
	return nil
}
func (s *memoryStore) DeleteGoogleConnectionGeneration(context.Context, db.DeleteGoogleConnectionGenerationParams) error {
	return nil
}
func (s *memoryStore) DeleteCalendarLinksGeneration(context.Context, db.DeleteCalendarLinksGenerationParams) error {
	return nil
}
func (s *memoryStore) CompleteEvent(_ context.Context, id string) error {
	s.events[id] = "done"
	return nil
}

func membershipPayload(t *testing.T, subject events.Subject, revision, generation int64) []byte {
	t.Helper()
	if subject == events.SubjectFamilyMemberJoined {
		payload, err := proto.Marshal(&familyv1.MemberJoinedEvent{FamilyId: testFamily, UserId: testUser, Revision: revision, MembershipGeneration: generation})
		if err != nil {
			t.Fatal(err)
		}
		return payload
	}
	payload, err := proto.Marshal(&familyv1.MemberRemovedEvent{FamilyId: testFamily, UserId: testUser, Revision: revision, MembershipGeneration: generation})
	if err != nil {
		t.Fatal(err)
	}
	return payload
}

func TestDelayedRemovalAfterRejoinPreservesNewGeneration(t *testing.T) {
	ctx := context.Background()
	store := newMemoryStore()
	consumer := NewWithStore(store, store, nil)
	if err := consumer.Handle(ctx, events.SubjectFamilyMemberJoined, membershipPayload(t, events.SubjectFamilyMemberJoined, 3, 2)); err != nil {
		t.Fatal(err)
	}
	store.assignee, store.reminder = 2, 2
	if err := consumer.Handle(ctx, events.SubjectFamilyMemberRemoved, membershipPayload(t, events.SubjectFamilyMemberRemoved, 2, 1)); err != nil {
		t.Fatal(err)
	}
	if store.state.Revision != 3 || store.state.Generation != 2 || !store.state.Active || store.known != 2 || store.assignee != 2 || store.reminder != 2 {
		t.Fatalf("new membership state was damaged: %+v known=%d assignee=%d reminder=%d", store.state, store.known, store.assignee, store.reminder)
	}
}

func TestMemberWriteSerializesBeforeRemovalCleanup(t *testing.T) {
	ctx := context.Background()
	store := newMemoryStore()
	consumer := NewWithStore(store, store, nil)
	locked := make(chan struct{})
	continueWrite := make(chan struct{})
	writeDone := make(chan error, 1)
	go func() {
		writeDone <- store.InTx(ctx, func(q db.Querier) error {
			state, err := q.GetMembershipStateForUpdate(ctx, db.GetMembershipStateForUpdateParams{FamilyID: pgconv.MustUUID(testFamily), UserID: pgconv.MustUUID(testUser)})
			if err != nil {
				return err
			}
			if !state.Active || state.Generation != 1 {
				return errInFlight
			}
			close(locked)
			<-continueWrite
			store.assignee = state.Generation
			return nil
		})
	}()
	<-locked
	removeDone := make(chan error, 1)
	removal := membershipPayload(t, events.SubjectFamilyMemberRemoved, 2, 1)
	go func() { removeDone <- consumer.Handle(ctx, events.SubjectFamilyMemberRemoved, removal) }()
	close(continueWrite)
	if err := <-writeDone; err != nil {
		t.Fatal(err)
	}
	if err := <-removeDone; err != nil {
		t.Fatal(err)
	}
	if store.assignee != -1 || store.state.Active {
		t.Fatalf("cleanup did not follow serialized write: state=%+v assignee=%d", store.state, store.assignee)
	}
}
