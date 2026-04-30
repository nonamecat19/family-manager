package handler

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/services/family/db"
)

type fakeStore struct {
	families    map[string]db.Family
	members     map[string]db.FamilyMember
	invitations map[string]db.FamilyInvitation
	settings    map[string]db.UserSetting
	revisions   map[string]int64
	outbox      []db.FamilyEventOutbox

	failOn map[string]error

	onTx  func()
	locks int
}

func newFakeStore() *fakeStore {
	return &fakeStore{
		families:    map[string]db.Family{},
		members:     map[string]db.FamilyMember{},
		invitations: map[string]db.FamilyInvitation{},
		settings:    map[string]db.UserSetting{},
		revisions:   map[string]int64{},
		failOn:      map[string]error{},
	}
}

func memberKey(familyID, userID pgtype.UUID) string {
	return pgconv.UUIDString(familyID) + "|" + pgconv.UUIDString(userID)
}

func (s *fakeStore) fail(op string) error { return s.failOn[op] }

func (s *fakeStore) CreateFamily(_ context.Context, arg db.CreateFamilyParams) (db.Family, error) {
	if err := s.fail("CreateFamily"); err != nil {
		return db.Family{}, err
	}
	fam := db.Family{
		ID:          pgconv.MustUUID(newUUID()),
		Name:        arg.Name,
		OwnerUserID: arg.OwnerUserID,
		CreatedAt:   pgtype.Timestamptz{Valid: true},
		UpdatedAt:   pgtype.Timestamptz{Valid: true},
	}
	s.families[pgconv.UUIDString(fam.ID)] = fam
	return fam, nil
}

func (s *fakeStore) GetFamily(_ context.Context, id pgtype.UUID) (db.Family, error) {
	fam, ok := s.families[pgconv.UUIDString(id)]
	if !ok {
		return db.Family{}, pgx.ErrNoRows
	}
	return fam, nil
}

func (s *fakeStore) UpdateFamily(_ context.Context, arg db.UpdateFamilyParams) (db.Family, error) {
	fam, ok := s.families[pgconv.UUIDString(arg.ID)]
	if !ok {
		return db.Family{}, pgx.ErrNoRows
	}
	fam.Name = arg.Name
	s.families[pgconv.UUIDString(arg.ID)] = fam
	return fam, nil
}

func (s *fakeStore) DeleteFamily(_ context.Context, id pgtype.UUID) error {
	delete(s.families, pgconv.UUIDString(id))
	return nil
}

func (s *fakeStore) AddMember(_ context.Context, arg db.AddMemberParams) (db.FamilyMember, error) {
	if err := s.fail("AddMember"); err != nil {
		return db.FamilyMember{}, err
	}
	m := db.FamilyMember{
		FamilyID:    arg.FamilyID,
		UserID:      arg.UserID,
		DisplayName: arg.DisplayName,
		Email:       arg.Email,
		Role:        arg.Role,
		JoinedAt:    pgtype.Timestamptz{Valid: true},
	}
	s.members[memberKey(arg.FamilyID, arg.UserID)] = m
	return m, nil
}

func (s *fakeStore) ListMembers(_ context.Context, familyID pgtype.UUID) ([]db.FamilyMember, error) {
	var out []db.FamilyMember
	for _, m := range s.members {
		if pgconv.UUIDString(m.FamilyID) == pgconv.UUIDString(familyID) {
			out = append(out, m)
		}
	}
	return out, nil
}

func (s *fakeStore) GetMembership(_ context.Context, userID pgtype.UUID) (db.FamilyMember, error) {
	for _, m := range s.members {
		if pgconv.UUIDString(m.UserID) == pgconv.UUIDString(userID) {
			return m, nil
		}
	}
	return db.FamilyMember{}, pgx.ErrNoRows
}

func (s *fakeStore) GetMembershipWithGeneration(ctx context.Context, userID pgtype.UUID) (db.GetMembershipWithGenerationRow, error) {
	m, err := s.GetMembership(ctx, userID)
	if err != nil {
		return db.GetMembershipWithGenerationRow{}, err
	}
	if err := s.fail("GetMemberEventRevision"); err != nil {
		return db.GetMembershipWithGenerationRow{}, err
	}
	return db.GetMembershipWithGenerationRow{
		FamilyID: m.FamilyID, Role: m.Role,
		MembershipGeneration: s.revisions[pgconv.UUIDString(userID)],
	}, nil
}

func (s *fakeStore) GetMember(_ context.Context, arg db.GetMemberParams) (db.FamilyMember, error) {
	m, ok := s.members[memberKey(arg.FamilyID, arg.UserID)]
	if !ok {
		return db.FamilyMember{}, pgx.ErrNoRows
	}
	return m, nil
}

func (s *fakeStore) RemoveMember(_ context.Context, arg db.RemoveMemberParams) (int64, error) {
	key := memberKey(arg.FamilyID, arg.UserID)
	if _, ok := s.members[key]; !ok {
		return 0, nil
	}
	delete(s.members, key)
	return 1, nil
}

func (s *fakeStore) CountAdmins(_ context.Context, familyID pgtype.UUID) (int64, error) {
	var n int64
	for _, m := range s.members {
		if pgconv.UUIDString(m.FamilyID) == pgconv.UUIDString(familyID) && m.Role == roleAdmin {
			n++
		}
	}
	return n, nil
}

func (s *fakeStore) CreateInvitation(
	_ context.Context, arg db.CreateInvitationParams,
) (db.FamilyInvitation, error) {
	if err := s.fail("CreateInvitation"); err != nil {
		return db.FamilyInvitation{}, err
	}
	inv := db.FamilyInvitation{
		ID:            pgconv.MustUUID(newUUID()),
		FamilyID:      arg.FamilyID,
		InviterUserID: arg.InviterUserID,
		Email:         arg.Email,
		Role:          arg.Role,
		TokenHash:     arg.TokenHash,
		Status:        invitationPending,
		ExpiresAt:     arg.ExpiresAt,
		CreatedAt:     pgtype.Timestamptz{Valid: true},
	}
	s.invitations[pgconv.UUIDString(inv.ID)] = inv
	return inv, nil
}

func (s *fakeStore) GetInvitation(_ context.Context, id pgtype.UUID) (db.FamilyInvitation, error) {
	inv, ok := s.invitations[pgconv.UUIDString(id)]
	if !ok {
		return db.FamilyInvitation{}, pgx.ErrNoRows
	}
	return inv, nil
}

func (s *fakeStore) GetInvitationByTokenHash(
	_ context.Context, hash string,
) (db.FamilyInvitation, error) {
	for _, inv := range s.invitations {
		if inv.TokenHash == hash {
			return inv, nil
		}
	}
	return db.FamilyInvitation{}, pgx.ErrNoRows
}

func (s *fakeStore) ListInvitations(
	_ context.Context, familyID pgtype.UUID,
) ([]db.FamilyInvitation, error) {
	var out []db.FamilyInvitation
	for _, inv := range s.invitations {
		if pgconv.UUIDString(inv.FamilyID) == pgconv.UUIDString(familyID) {
			out = append(out, inv)
		}
	}
	return out, nil
}

func (s *fakeStore) MarkInvitationAccepted(
	_ context.Context, arg db.MarkInvitationAcceptedParams,
) (db.FamilyInvitation, error) {
	if err := s.fail("MarkInvitationAccepted"); err != nil {
		return db.FamilyInvitation{}, err
	}
	inv, ok := s.invitations[pgconv.UUIDString(arg.ID)]
	if !ok || inv.Status != invitationPending {
		return db.FamilyInvitation{}, pgx.ErrNoRows
	}
	inv.Status = "accepted"
	inv.AcceptedBy = arg.AcceptedBy
	s.invitations[pgconv.UUIDString(arg.ID)] = inv
	return inv, nil
}

func (s *fakeStore) MarkInvitationRevoked(_ context.Context, id pgtype.UUID) (int64, error) {
	inv, ok := s.invitations[pgconv.UUIDString(id)]
	if !ok || inv.Status != invitationPending {
		return 0, nil
	}
	inv.Status = "revoked"
	s.invitations[pgconv.UUIDString(id)] = inv
	return 1, nil
}

func (s *fakeStore) ExpireStaleInvitations(context.Context) (int64, error) { return 0, nil }

func (s *fakeStore) AllocateMemberEventRevision(_ context.Context, userID pgtype.UUID) (int64, error) {
	if err := s.fail("AllocateMemberEventRevision"); err != nil {
		return 0, err
	}
	key := pgconv.UUIDString(userID)
	s.revisions[key]++
	return s.revisions[key], nil
}

func (s *fakeStore) GetMemberEventRevision(_ context.Context, userID pgtype.UUID) (int64, error) {
	if err := s.fail("GetMemberEventRevision"); err != nil {
		return 0, err
	}
	return s.revisions[pgconv.UUIDString(userID)], nil
}

func (s *fakeStore) InsertFamilyOutboxEvent(_ context.Context, arg db.InsertFamilyOutboxEventParams) error {
	if err := s.fail("InsertFamilyOutboxEvent"); err != nil {
		return err
	}
	s.outbox = append(s.outbox, db.FamilyEventOutbox{
		ID: arg.ID, Subject: arg.Subject, Payload: arg.Payload, MemberUserID: arg.MemberUserID,
		Revision: arg.Revision,
	})
	return nil
}

func (s *fakeStore) ClaimFamilyOutboxEvents(context.Context, db.ClaimFamilyOutboxEventsParams) ([]db.FamilyEventOutbox, error) {
	return nil, nil
}

func (s *fakeStore) MarkFamilyOutboxPublished(context.Context, pgtype.UUID) (int64, error) {
	return 0, nil
}

func (s *fakeStore) RecordFamilyOutboxFailure(context.Context, db.RecordFamilyOutboxFailureParams) (int64, error) {
	return 0, nil
}

func (s *fakeStore) DeadLetterFamilyOutbox(context.Context, db.DeadLetterFamilyOutboxParams) (int64, error) {
	return 0, nil
}

func (s *fakeStore) sawSubject(subject events.Subject) bool {
	for _, row := range s.outbox {
		if events.Subject(row.Subject) == subject {
			return true
		}
	}
	return false
}

var errBoom = errors.New("boom")

var uuidCounter int

func newUUID() string {
	uuidCounter++
	return fmt.Sprintf("00000000-0000-4000-8000-%012d", uuidCounter)
}

func (s *fakeStore) LockFamily(_ context.Context, id pgtype.UUID) (pgtype.UUID, error) {
	if _, ok := s.families[pgconv.UUIDString(id)]; !ok {
		return pgtype.UUID{}, pgx.ErrNoRows
	}
	s.locks++
	return id, nil
}

func (s *fakeStore) InTx(_ context.Context, fn func(db.Querier) error) error {
	if s.onTx != nil {
		hook := s.onTx
		s.onTx = nil
		hook()
	}
	families := maps.Clone(s.families)
	members := maps.Clone(s.members)
	invitations := maps.Clone(s.invitations)
	revisions := maps.Clone(s.revisions)
	outbox := append([]db.FamilyEventOutbox(nil), s.outbox...)

	if err := fn(s); err != nil {
		s.families, s.members, s.invitations = families, members, invitations
		s.revisions, s.outbox = revisions, outbox
		return err
	}
	return nil
}

func (s *fakeStore) GetUserSettings(_ context.Context, userID pgtype.UUID) (db.UserSetting, error) {
	row, ok := s.settings[pgconv.UUIDString(userID)]
	if !ok {
		return db.UserSetting{}, pgx.ErrNoRows
	}
	return row, nil
}

func (s *fakeStore) UpsertUserSettings(
	_ context.Context, arg db.UpsertUserSettingsParams,
) (db.UserSetting, error) {
	if s.settings == nil {
		s.settings = map[string]db.UserSetting{}
	}
	key := pgconv.UUIDString(arg.UserID)
	row := s.settings[key]
	row.UserID = arg.UserID
	if arg.Locale != "" {
		row.Locale = arg.Locale
	}
	if arg.Timezone != "" {
		row.Timezone = arg.Timezone
	}
	row.UpdatedAt = pgtype.Timestamptz{Time: time.Now(), Valid: true}
	s.settings[key] = row
	return row, nil
}

func (s *fakeStore) OldestUnpublishedFamilyOutboxAge(context.Context) (float64, error) { return 0, nil }
