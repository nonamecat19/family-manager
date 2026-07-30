package handler

import (
	"context"
	"errors"
	"log/slog"
	"unicode/utf8"

	"connectrpc.com/connect"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	capturev1 "github.com/nnc/family-manager/sdk/go/capture/v1"
	"github.com/nnc/family-manager/services/capture/db"
	"github.com/nnc/family-manager/services/capture/internal/crypto"
	"github.com/nnc/family-manager/services/capture/internal/parser"
)

func (h *Handler) SubmitNotifications(ctx context.Context, req *connect.Request[capturev1.SubmitNotificationsRequest]) (*connect.Response[capturev1.SubmitNotificationsResponse], error) {
	claims, err := auth.Require(ctx)
	if err != nil {
		return nil, err
	}
	familyID, userID, err := h.membershipOf(ctx, claims.UserID)
	if err != nil {
		return nil, err
	}
	if len(req.Msg.Notifications) > 100 {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("at most 100 notifications are allowed"))
	}
	familyUUID, userUUID := pgconv.MustUUID(familyID), pgconv.MustUUID(userID)
	if err := h.ensureMembership(ctx, h.q, familyUUID, userUUID, claims.MembershipGeneration); err != nil {
		return nil, err
	}
	settings, err := h.q.GetCaptureSettings(ctx, db.GetCaptureSettingsParams{FamilyID: familyUUID, UserID: userUUID})
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, h.internal(ctx, err, "get capture settings")
	}
	allowed := make(map[string]struct{}, len(settings.AllowedPackages))
	for _, pkg := range settings.AllowedPackages {
		allowed[pkg] = struct{}{}
	}
	results := make([]*capturev1.SubmitItemResult, 0, len(req.Msg.Notifications))
	for _, item := range req.Msg.Notifications {
		result := &capturev1.SubmitItemResult{NotificationKey: item.GetNotificationKey()}
		switch {
		case invalidCaptured(item):
			result.Result = capturev1.SubmitResult_SUBMIT_RESULT_REJECTED
			result.RejectReason = capturev1.SubmitRejectReason_SUBMIT_REJECT_REASON_INVALID
		case errors.Is(err, pgx.ErrNoRows) || !settings.Enabled:
			result.Result = capturev1.SubmitResult_SUBMIT_RESULT_REJECTED
			result.RejectReason = capturev1.SubmitRejectReason_SUBMIT_REJECT_REASON_DISABLED
		case func() bool { _, ok := allowed[item.PackageName]; return !ok }():
			result.Result = capturev1.SubmitResult_SUBMIT_RESULT_REJECTED
			result.RejectReason = capturev1.SubmitRejectReason_SUBMIT_REJECT_REASON_NOT_ALLOWED
		default:
			result, err = h.submitOne(ctx, familyID, userID, familyUUID, userUUID, claims.MembershipGeneration, item)
			if err != nil {
				return nil, h.internal(ctx, err, "submit captured notification")
			}
		}
		results = append(results, result)
	}
	return connect.NewResponse(&capturev1.SubmitNotificationsResponse{Results: results}), nil
}

func invalidCaptured(item *capturev1.CapturedNotification) bool {
	if item == nil || runeLen(item.DeviceId) == 0 || runeLen(item.DeviceId) > 256 || runeLen(item.NotificationKey) == 0 || runeLen(item.NotificationKey) > 512 || runeLen(item.PackageName) == 0 || runeLen(item.PackageName) > 255 || !androidPackageName.MatchString(item.PackageName) || runeLen(item.Title) > 512 || runeLen(item.Text) > 4096 {
		return true
	}
	return false
}

func runeLen(value string) int { return utf8.RuneCountInString(value) }

func (h *Handler) submitOne(ctx context.Context, familyText, userText string, familyID, userID pgtype.UUID, generation int64, item *capturev1.CapturedNotification) (*capturev1.SubmitItemResult, error) {
	result := &capturev1.SubmitItemResult{NotificationKey: item.NotificationKey}
	err := h.tx.InTx(ctx, func(q db.Querier) error {
		if err := h.ensureMembership(ctx, q, familyID, userID, generation); err != nil {
			return err
		}
		deleted, err := q.IsDeletedKey(ctx, db.IsDeletedKeyParams{FamilyID: familyID, UserID: userID, DeviceID: item.DeviceId, NotificationKey: item.NotificationKey})
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if err == nil && deleted > 0 {
			result.Result = capturev1.SubmitResult_SUBMIT_RESULT_DUPLICATE
			return nil
		}
		parsed, parseErr := parser.ParseNotification(item.Text + " " + item.Title)
		if parseErr != nil {
			h.log.WarnContext(ctx, "capture parse failed", slog.String("parser_id", "registry"), slog.String("reason_code", "parse_error"))
		}
		if parsed != nil && parsed.Amount != nil && (parsed.Amount.Money.AmountMinor < 0 || runeLen(parsed.Merchant) > 512 || runeLen(parsed.CardHint) > 32 || runeLen(parsed.ParserID) == 0 || runeLen(parsed.ParserID) > 128) {
			result.Result = capturev1.SubmitResult_SUBMIT_RESULT_REJECTED
			result.RejectReason = capturev1.SubmitRejectReason_SUBMIT_REJECT_REASON_INVALID
			return nil
		}
		id := pgconv.MustUUID(uuid.NewString())
		owner := func(field string) []byte {
			return crypto.Owner("capture", familyText, userText, pgconv.UUIDString(id), field)
		}
		title, err := h.box.Seal(item.Title, owner("title"))
		if err != nil {
			return err
		}
		text, err := h.box.Seal(item.Text, owner("text"))
		if err != nil {
			return err
		}
		postedAt := h.now()
		if item.PostedAt != nil {
			postedAt = item.PostedAt.AsTime()
		}
		notification, err := q.InsertCapturedNotification(ctx, db.InsertCapturedNotificationParams{ID: id, FamilyID: familyID, UserID: userID, DeviceID: item.DeviceId, NotificationKey: item.NotificationKey, PackageName: item.PackageName, TitleSealed: title, TextSealed: text, PostedAt: pgconv.TimestampFrom(postedAt)})
		if errors.Is(err, pgx.ErrNoRows) {
			existing, lookupErr := findCapturedByKey(ctx, q, familyID, userID, item.DeviceId, item.NotificationKey)
			if lookupErr != nil {
				return lookupErr
			}
			result.Result = capturev1.SubmitResult_SUBMIT_RESULT_DUPLICATE
			result.NotificationId = pgconv.UUIDString(existing.ID)
			suggestion, lookupErr := q.GetSuggestionByNotification(ctx, db.GetSuggestionByNotificationParams{NotificationID: existing.ID, FamilyID: familyID, UserID: userID})
			if lookupErr == nil {
				result.SuggestionId = pgconv.UUIDString(suggestion.ID)
			} else if !errors.Is(lookupErr, pgx.ErrNoRows) {
				return lookupErr
			}
			return nil
		}
		if err != nil {
			return err
		}
		var suggestionID string
		if parsed != nil && parsed.Amount != nil {
			var accountID, categoryID pgtype.UUID
			rule, lookupErr := q.FindPrefillRuleByCardHint(ctx, db.FindPrefillRuleByCardHintParams{FamilyID: familyID, UserID: userID, MatchValue: parsed.CardHint})
			if errors.Is(lookupErr, pgx.ErrNoRows) && parsed.Merchant != "" {
				rule, lookupErr = q.FindPrefillRuleByMerchant(ctx, db.FindPrefillRuleByMerchantParams{FamilyID: familyID, UserID: userID, MatchValue: parsed.Merchant})
			}
			if lookupErr == nil {
				accountID, categoryID = rule.AccountID, rule.CategoryID
			} else if !errors.Is(lookupErr, pgx.ErrNoRows) {
				return lookupErr
			}
			var balanceMinor *int64
			var balanceCurrency *string
			if parsed.Balance != nil {
				balanceMinor, balanceCurrency = &parsed.Balance.AmountMinor, &parsed.Balance.Currency
			}
			suggestion, insertErr := q.InsertSuggestion(ctx, db.InsertSuggestionParams{FamilyID: familyID, UserID: userID, NotificationID: notification.ID, Status: "pending", AmountMinor: parsed.Amount.Money.AmountMinor, CurrencyCode: parsed.Amount.Money.Currency, Direction: string(parsed.Amount.Direction), Merchant: parsed.Merchant, CardHint: parsed.CardHint, BalanceMinor: balanceMinor, BalanceCurrencyCode: balanceCurrency, ParserID: parsed.ParserID, OccurredAt: pgconv.TimestampFrom(postedAt), SuggestedAccountID: accountID, SuggestedCategoryID: categoryID})
			if insertErr != nil {
				return insertErr
			}
			suggestionID = pgconv.UUIDString(suggestion.ID)
		}
		result.Result = capturev1.SubmitResult_SUBMIT_RESULT_ACCEPTED
		result.NotificationId = pgconv.UUIDString(notification.ID)
		result.SuggestionId = suggestionID
		return nil
	})
	return result, err
}

func findCapturedByKey(ctx context.Context, q db.Querier, familyID, userID pgtype.UUID, deviceID, key string) (db.CapturedNotification, error) {
	params := db.ListCapturedNotificationsParams{FamilyID: familyID, UserID: userID, PageSize: 100}
	for {
		rows, err := q.ListCapturedNotifications(ctx, params)
		if err != nil {
			return db.CapturedNotification{}, err
		}
		for _, row := range rows {
			if row.DeviceID == deviceID && row.NotificationKey == key {
				return row, nil
			}
		}
		if len(rows) < int(params.PageSize) {
			return db.CapturedNotification{}, pgx.ErrNoRows
		}
		last := rows[len(rows)-1]
		params.CursorReceivedAt = last.ReceivedAt
		params.CursorID = last.ID
	}
}
