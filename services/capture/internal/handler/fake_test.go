package handler

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/services/capture/db"
)

type fakeQuerier struct {
	db.Querier
	mu          sync.Mutex
	settings    map[string]db.CaptureSetting
	memberships map[string]db.LockCaptureMembershipRow
}

var _ db.Querier = (*fakeQuerier)(nil)

func newFakeQuerier() *fakeQuerier {
	return &fakeQuerier{settings: make(map[string]db.CaptureSetting), memberships: make(map[string]db.LockCaptureMembershipRow)}
}

func (f *fakeQuerier) GetCaptureSettings(_ context.Context, arg db.GetCaptureSettingsParams) (db.CaptureSetting, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	setting, ok := f.settings[settingsKey(arg.FamilyID, arg.UserID)]
	if !ok {
		return db.CaptureSetting{}, pgx.ErrNoRows
	}
	setting.AllowedPackages = append([]string(nil), setting.AllowedPackages...)
	return setting, nil
}

func TestFakeQuerierGetCaptureSettingsCopiesAllowedPackages(t *testing.T) {
	f := newFakeQuerier()
	params := db.GetCaptureSettingsParams{}
	key := settingsKey(params.FamilyID, params.UserID)
	f.settings[key] = db.CaptureSetting{AllowedPackages: []string{"com.bank.mobile"}}

	got, err := f.GetCaptureSettings(context.Background(), params)
	if err != nil {
		t.Fatalf("GetCaptureSettings: %v", err)
	}
	got.AllowedPackages[0] = "com.attacker.changed"

	stored, err := f.GetCaptureSettings(context.Background(), params)
	if err != nil {
		t.Fatalf("GetCaptureSettings after mutation: %v", err)
	}
	if stored.AllowedPackages[0] != "com.bank.mobile" {
		t.Fatalf("stored AllowedPackages mutated through fetched value: %v", stored.AllowedPackages)
	}
}

func (f *fakeQuerier) UpsertCaptureSettings(_ context.Context, arg db.UpsertCaptureSettingsParams) (db.CaptureSetting, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	now := time.Now()
	setting := db.CaptureSetting{
		FamilyID: arg.FamilyID, UserID: arg.UserID, Enabled: arg.Enabled,
		AllowedPackages: append([]string(nil), arg.AllowedPackages...),
		CreatedAt:       pgconv.TimestampFrom(now), UpdatedAt: pgconv.TimestampFrom(now),
	}
	f.settings[settingsKey(arg.FamilyID, arg.UserID)] = setting
	return setting, nil
}

func (f *fakeQuerier) LockCaptureMembership(_ context.Context, arg db.LockCaptureMembershipParams) (db.LockCaptureMembershipRow, error) {
	generation := int64(0)
	active := true
	if f.memberships != nil {
		if state, ok := f.memberships[settingsKey(arg.FamilyID, arg.UserID)]; ok {
			generation, active = state.MembershipGeneration, state.Active
		}
	}
	return db.LockCaptureMembershipRow{MembershipGeneration: generation, Active: active}, nil
}

func (f *fakeQuerier) ApplyCaptureMemberJoined(_ context.Context, _ db.ApplyCaptureMemberJoinedParams) (db.ApplyCaptureMemberJoinedRow, error) {
	return db.ApplyCaptureMemberJoinedRow{}, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) ApplyCaptureMemberRemoved(_ context.Context, _ db.ApplyCaptureMemberRemovedParams) (db.ApplyCaptureMemberRemovedRow, error) {
	return db.ApplyCaptureMemberRemovedRow{}, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) CleanupCaptureGenerationOnMemberRemoved(_ context.Context, _ db.CleanupCaptureGenerationOnMemberRemovedParams) (int64, error) {
	return 0, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) CleanupCapturedGenerationOnMemberRemoved(_ context.Context, _ db.CleanupCapturedGenerationOnMemberRemovedParams) (int64, error) {
	return 0, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) CleanupDeletedKeysGenerationOnMemberRemoved(_ context.Context, _ db.CleanupDeletedKeysGenerationOnMemberRemovedParams) (int64, error) {
	return 0, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) CleanupPrefillGenerationOnMemberRemoved(_ context.Context, _ db.CleanupPrefillGenerationOnMemberRemovedParams) (int64, error) {
	return 0, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) CleanupSettingsGenerationOnMemberRemoved(_ context.Context, _ db.CleanupSettingsGenerationOnMemberRemovedParams) (int64, error) {
	return 0, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) ClearPrefillRules(_ context.Context, _ db.ClearPrefillRulesParams) (int64, error) {
	return 0, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) CountCapturedNotifications(_ context.Context, _ db.CountCapturedNotificationsParams) (int32, error) {
	return 0, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) CountDeletedNotificationKeys(_ context.Context, _ db.CountDeletedNotificationKeysParams) (int32, error) {
	return 0, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) CountPendingSuggestions(_ context.Context, _ db.CountPendingSuggestionsParams) (int32, error) {
	return 0, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) DeleteCapturedNotification(_ context.Context, _ db.DeleteCapturedNotificationParams) (int64, error) {
	return 0, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) DeleteOldCapturedNotifications(_ context.Context, _ db.DeleteOldCapturedNotificationsParams) (int64, error) {
	return 0, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) DeleteOldDeletedNotificationKeys(_ context.Context, _ db.DeleteOldDeletedNotificationKeysParams) (int64, error) {
	return 0, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) DeletePrefillRule(_ context.Context, _ db.DeletePrefillRuleParams) (int64, error) {
	return 0, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) DeleteSuggestion(_ context.Context, _ db.DeleteSuggestionParams) (int64, error) {
	return 0, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) FindPrefillRuleByCardHint(_ context.Context, _ db.FindPrefillRuleByCardHintParams) (db.PrefillRule, error) {
	return db.PrefillRule{}, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) FindPrefillRuleByMerchant(_ context.Context, _ db.FindPrefillRuleByMerchantParams) (db.PrefillRule, error) {
	return db.PrefillRule{}, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) GetCapturedNotification(_ context.Context, _ db.GetCapturedNotificationParams) (db.CapturedNotification, error) {
	return db.CapturedNotification{}, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) GetPrefillRule(_ context.Context, _ db.GetPrefillRuleParams) (db.PrefillRule, error) {
	return db.PrefillRule{}, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) GetSuggestion(_ context.Context, _ db.GetSuggestionParams) (db.Suggestion, error) {
	return db.Suggestion{}, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) GetSuggestionByNotification(_ context.Context, _ db.GetSuggestionByNotificationParams) (db.Suggestion, error) {
	return db.Suggestion{}, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) InsertCapturedNotification(_ context.Context, _ db.InsertCapturedNotificationParams) (db.CapturedNotification, error) {
	return db.CapturedNotification{}, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) InsertDeletedNotificationKey(_ context.Context, _ db.InsertDeletedNotificationKeyParams) (db.DeletedNotificationKey, error) {
	return db.DeletedNotificationKey{}, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) InsertPrefillRule(_ context.Context, _ db.InsertPrefillRuleParams) (db.PrefillRule, error) {
	return db.PrefillRule{}, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) InsertSuggestion(_ context.Context, _ db.InsertSuggestionParams) (db.Suggestion, error) {
	return db.Suggestion{}, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) IsDeletedKey(_ context.Context, _ db.IsDeletedKeyParams) (int32, error) {
	return 0, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) ListCapturedNotifications(_ context.Context, _ db.ListCapturedNotificationsParams) ([]db.CapturedNotification, error) {
	return nil, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) ListDeletedNotificationKeys(_ context.Context, _ db.ListDeletedNotificationKeysParams) ([]db.DeletedNotificationKey, error) {
	return nil, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) ListPrefillRules(_ context.Context, _ db.ListPrefillRulesParams) ([]db.PrefillRule, error) {
	return nil, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) ListSuggestions(_ context.Context, _ db.ListSuggestionsParams) ([]db.Suggestion, error) {
	return nil, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) PruneTombstonesOlderThan1Year(_ context.Context, _ db.PruneTombstonesOlderThan1YearParams) (int64, error) {
	return 0, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) PurgeNotificationText(_ context.Context, _ db.PurgeNotificationTextParams) (int64, error) {
	return 0, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) UpdateCaptureSettings(_ context.Context, _ db.UpdateCaptureSettingsParams) (db.CaptureSetting, error) {
	return db.CaptureSetting{}, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) UpdatePrefillRule(_ context.Context, _ db.UpdatePrefillRuleParams) (db.PrefillRule, error) {
	return db.PrefillRule{}, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) UpdateSuggestionAccountCategory(_ context.Context, _ db.UpdateSuggestionAccountCategoryParams) (db.Suggestion, error) {
	return db.Suggestion{}, errors.New("fake querier method not configured")
}

func (f *fakeQuerier) UpdateSuggestionStatus(_ context.Context, _ db.UpdateSuggestionStatusParams) (db.Suggestion, error) {
	return db.Suggestion{}, errors.New("fake querier method not configured")
}

func settingsKey(familyID, userID pgtype.UUID) string {
	return pgconv.UUIDString(familyID) + "/" + pgconv.UUIDString(userID)
}
