package handler

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"regexp"
	"strings"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
	capturev1 "github.com/nnc/family-manager/sdk/go/capture/v1"
	capturev1connect "github.com/nnc/family-manager/sdk/go/capture/v1/capturev1connect"
	"github.com/nnc/family-manager/services/capture/db"
	"github.com/nnc/family-manager/services/capture/internal/crypto"
	"github.com/nnc/family-manager/services/capture/internal/parser"
)

type Handler struct {
	q   db.Querier
	tx  Tx
	bus EventBus
	box *crypto.Box
	log *slog.Logger
	now func() time.Time
}

type Tx interface {
	InTx(ctx context.Context, fn func(q db.Querier) error) error
}

type EventBus interface {
	Publish(ctx context.Context, subject string, payload any) error
}

type Options struct {
	Queries db.Querier
	Tx      Tx
	Bus     EventBus
	Box     *crypto.Box
	Log     *slog.Logger
	Now     func() time.Time
}

func New(opts Options) *Handler {
	h := &Handler{
		q:   opts.Queries,
		tx:  opts.Tx,
		bus: opts.Bus,
		box: opts.Box,
		log: opts.Log,
		now: opts.Now,
	}
	if h.log == nil {
		h.log = slog.Default()
	}
	if h.now == nil {
		h.now = time.Now
	}
	if h.tx == nil {
		h.tx = withoutTx{h.q}
	}
	if h.bus == nil {
		h.bus = noopBus{}
	}
	if h.box == nil {
		h.box = &crypto.Box{}
	}
	return h
}

func (h *Handler) SubmitNotifications(
	ctx context.Context, req *connect.Request[capturev1.SubmitNotificationsRequest],
) (*connect.Response[capturev1.SubmitNotificationsResponse], error) {
	claims, err := auth.Require(ctx)
	if err != nil {
		return nil, err
	}

	familyID, userID, err := h.membershipOf(ctx, claims.UserID)
	if err != nil {
		return nil, err
	}

	settings, err := h.q.GetCaptureSettings(ctx, db.GetCaptureSettingsParams{
		FamilyID: pgconv.MustUUID(familyID),
		UserID:   pgconv.MustUUID(userID),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, connect.NewError(connect.CodeFailedPrecondition, errors.New("capture not configured"))
		}
		return nil, h.internal(ctx, err, "get capture settings")
	}

	if !settings.Enabled {
		return nil, connect.NewError(connect.CodeFailedPrecondition, errors.New("capture is disabled"))
	}

	allowed := make(map[string]struct{}, len(settings.AllowedPackages))
	for _, pkg := range settings.AllowedPackages {
		allowed[pkg] = struct{}{}
	}

	famUUID := pgconv.MustUUID(familyID)
	userUUID := pgconv.MustUUID(userID)

	results := make([]*capturev1.SubmitItemResult, 0, len(req.Msg.Notifications))
	for _, n := range req.Msg.Notifications {
		if len(allowed) > 0 {
			if _, ok := allowed[n.PackageName]; !ok {
				results = append(results, &capturev1.SubmitItemResult{
					NotificationKey: n.NotificationKey,
					Result:          capturev1.SubmitResult_SUBMIT_RESULT_REJECTED,
					RejectReason:    capturev1.SubmitRejectReason_SUBMIT_REJECT_REASON_NOT_ALLOWED,
				})
				continue
			}
		}

		inserted, err := h.q.InsertCapturedNotification(ctx, db.InsertCapturedNotificationParams{
			FamilyID:        famUUID,
			UserID:          userUUID,
			DeviceID:        n.DeviceId,
			NotificationKey: n.NotificationKey,
			PackageName:     n.PackageName,
			TitleSealed:     h.sealText(ctx, n.Title, familyID, userID, n.NotificationKey, "title"),
			TextSealed:      h.sealText(ctx, n.Text, familyID, userID, n.NotificationKey, "text"),
			PostedAt:        pgconv.TimestampFrom(n.PostedAt.AsTime()),
		})
		if err != nil {
			return nil, h.internal(ctx, err, "insert captured notification")
		}

		if !inserted.ID.Valid {
			existing, err := h.q.GetCapturedNotification(ctx, db.GetCapturedNotificationParams{
				FamilyID: famUUID, UserID: userUUID,
			})
			if err == nil {
				results = append(results, &capturev1.SubmitItemResult{
					NotificationKey: n.NotificationKey,
					Result:          capturev1.SubmitResult_SUBMIT_RESULT_DUPLICATE,
					NotificationId:  pgconv.UUIDString(existing.ID),
				})
				continue
			}
			results = append(results, &capturev1.SubmitItemResult{
				NotificationKey: n.NotificationKey,
				Result:          capturev1.SubmitResult_SUBMIT_RESULT_DUPLICATE,
			})
			continue
		}

		suggestion := h.parseAndCreateSuggestion(ctx, famUUID, userUUID, inserted, n)

		results = append(results, &capturev1.SubmitItemResult{
			NotificationKey: n.NotificationKey,
			Result:          capturev1.SubmitResult_SUBMIT_RESULT_ACCEPTED,
			NotificationId:  pgconv.UUIDString(inserted.ID),
			SuggestionId:    suggestion,
		})
	}

	return connect.NewResponse(&capturev1.SubmitNotificationsResponse{Results: results}), nil
}

func (h *Handler) parseAndCreateSuggestion(ctx context.Context, familyID, userID pgtype.UUID, notif db.CapturedNotification, captured *capturev1.CapturedNotification) string {
	rawText := captured.Text + " " + captured.Title

	parsed, err := parser.ParseNotification(rawText)
	if err != nil || parsed == nil {
		return ""
	}

	occurredAt := time.Now()
	if captured.PostedAt != nil {
		occurredAt = captured.PostedAt.AsTime()
	}

	var balanceMinor *int64
	var balanceCurrencyCode *string
	if parsed.Balance != nil {
		balanceMinor = &parsed.Balance.AmountMinor
		balanceCurrencyCode = &parsed.Balance.Currency
	}

	inserted, err := h.q.InsertSuggestion(ctx, db.InsertSuggestionParams{
		FamilyID:            familyID,
		UserID:              userID,
		NotificationID:      notif.ID,
		Status:              "pending",
		AmountMinor:         parsed.Amount.Money.AmountMinor,
		CurrencyCode:        parsed.Amount.Money.Currency,
		Direction:           string(parsed.Amount.Direction),
		Merchant:            parsed.Merchant,
		CardHint:            parsed.CardHint,
		BalanceMinor:        balanceMinor,
		BalanceCurrencyCode: balanceCurrencyCode,
		ParserID:            parsed.ParserID,
		OccurredAt:          pgconv.TimestampFrom(occurredAt),
	})
	if err != nil {
		h.log.Warn("create suggestion failed", slog.String("error", err.Error()))
		return ""
	}

	return pgconv.UUIDString(inserted.ID)
}

func (h *Handler) ListSuggestions(
	ctx context.Context, req *connect.Request[capturev1.ListSuggestionsRequest],
) (*connect.Response[capturev1.ListSuggestionsResponse], error) {
	claims, err := auth.Require(ctx)
	if err != nil {
		return nil, err
	}

	familyID, userID, err := h.membershipOf(ctx, claims.UserID)
	if err != nil {
		return nil, err
	}

	famUUID := pgconv.MustUUID(familyID)
	userUUID := pgconv.MustUUID(userID)

	var status string
	switch req.Msg.GetStatus() {
	case capturev1.SuggestionStatus_SUGGESTION_STATUS_UNSPECIFIED:
	case capturev1.SuggestionStatus_SUGGESTION_STATUS_PENDING:
		status = "pending"
	case capturev1.SuggestionStatus_SUGGESTION_STATUS_CONFIRMED:
		status = "confirmed"
	case capturev1.SuggestionStatus_SUGGESTION_STATUS_DISMISSED:
		status = "dismissed"
	default:
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("invalid suggestion status"))
	}

	pageSize := int(req.Msg.GetPageSize())
	if pageSize <= 0 {
		pageSize = 20
	}
	if pageSize > 100 {
		pageSize = 100
	}

	var cursorOccurredAt *time.Time
	var cursorID pgtype.UUID
	if req.Msg.GetCursor() != "" {
		cursorOccurredAt, cursorID, err = decodeCursor(req.Msg.GetCursor())
		if err != nil {
			return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("invalid cursor: %w", err))
		}
	}

	var cursorOccurredAtParam pgtype.Timestamptz
	if cursorOccurredAt != nil {
		cursorOccurredAtParam = pgconv.TimestampFrom(*cursorOccurredAt)
	}

	var cursorIDParam pgtype.UUID
	if cursorID.Valid {
		cursorIDParam = cursorID
	}

	suggestions, err := h.q.ListSuggestions(ctx, db.ListSuggestionsParams{
		FamilyID:         famUUID,
		UserID:           userUUID,
		Status:           status,
		PageSize:         int32(pageSize),
		CursorOccurredAt: cursorOccurredAtParam,
		CursorID:         cursorIDParam,
	})
	if err != nil {
		return nil, h.internal(ctx, err, "list suggestions")
	}

	pendingCount, err := h.q.CountPendingSuggestions(ctx, db.CountPendingSuggestionsParams{
		FamilyID: famUUID,
		UserID:   userUUID,
	})
	if err != nil {
		return nil, h.internal(ctx, err, "count pending suggestions")
	}

	var nextCursor string
	if len(suggestions) == pageSize {
		last := suggestions[len(suggestions)-1]
		nextCursor = encodeCursor(last.OccurredAt.Time, last.ID)
	}

	protoSuggestions := make([]*capturev1.Suggestion, 0, len(suggestions))
	for _, s := range suggestions {
		protoSuggestions = append(protoSuggestions, h.toProtoSuggestion(s))
	}

	return connect.NewResponse(&capturev1.ListSuggestionsResponse{
		Suggestions:  protoSuggestions,
		NextCursor:   nextCursor,
		PendingCount: pendingCount,
	}), nil
}

func (h *Handler) ConfirmSuggestion(
	ctx context.Context, req *connect.Request[capturev1.ConfirmSuggestionRequest],
) (*connect.Response[capturev1.ConfirmSuggestionResponse], error) {
	claims, err := auth.Require(ctx)
	if err != nil {
		return nil, err
	}

	familyID, userID, err := h.membershipOf(ctx, claims.UserID)
	if err != nil {
		return nil, err
	}

	famUUID := pgconv.MustUUID(familyID)
	userUUID := pgconv.MustUUID(userID)

	if req.Msg.GetSuggestionId() == "" {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("suggestion_id is required"))
	}
	suggestionID, err := pgconv.UUID(req.Msg.GetSuggestionId())
	if err != nil {
		return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("invalid suggestion_id: %w", err))
	}

	if req.Msg.GetFinanceTransactionId() == "" {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("finance_transaction_id is required"))
	}
	financeTransactionID, err := pgconv.UUID(req.Msg.GetFinanceTransactionId())
	if err != nil {
		return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("invalid finance_transaction_id: %w", err))
	}

	var accountID, categoryID pgtype.UUID
	if req.Msg.GetAccountId() != "" {
		accountID, err = pgconv.UUID(req.Msg.GetAccountId())
		if err != nil {
			return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("invalid account_id: %w", err))
		}
	}
	if req.Msg.GetCategoryId() != "" {
		categoryID, err = pgconv.UUID(req.Msg.GetCategoryId())
		if err != nil {
			return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("invalid category_id: %w", err))
		}
	}

	var updated db.Suggestion
	err = h.tx.InTx(ctx, func(q db.Querier) error {
		suggestion, err := q.GetSuggestion(ctx, db.GetSuggestionParams{
			ID:       suggestionID,
			FamilyID: famUUID,
			UserID:   userUUID,
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return connect.NewError(connect.CodeNotFound, errors.New("suggestion not found"))
			}
			return h.internal(ctx, err, "get suggestion")
		}
		if suggestion.Status == "confirmed" && suggestion.FinanceTransactionID.Valid && suggestion.FinanceTransactionID == financeTransactionID {
			updated = suggestion
			return nil
		}
		if suggestion.Status != "pending" {
			return connect.NewError(connect.CodeFailedPrecondition, errors.New("suggestion is not pending"))
		}
		updated, err = q.UpdateSuggestionStatus(ctx, db.UpdateSuggestionStatusParams{
			ID:                   suggestionID,
			FamilyID:             famUUID,
			UserID:               userUUID,
			Status:               "confirmed",
			DecidedAt:            pgconv.TimestampFrom(h.now()),
			FinanceTransactionID: financeTransactionID,
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				current, readErr := h.getSuggestionAfterLostTransition(ctx, q, suggestionID, famUUID, userUUID)
				if readErr != nil {
					return readErr
				}
				if current.Status == "confirmed" && current.FinanceTransactionID.Valid && current.FinanceTransactionID == financeTransactionID {
					updated = current
					return nil
				}
				return connect.NewError(connect.CodeFailedPrecondition, errors.New("suggestion changed before confirmation"))
			}
			return h.internal(ctx, err, "update suggestion status")
		}

		learnedAccountID := suggestion.SuggestedAccountID
		if accountID.Valid {
			learnedAccountID = accountID
		}
		learnedCategoryID := suggestion.SuggestedCategoryID
		if categoryID.Valid {
			learnedCategoryID = categoryID
		}
		if accountID.Valid || categoryID.Valid {
			updated, err = q.UpdateSuggestionAccountCategory(ctx, db.UpdateSuggestionAccountCategoryParams{
				ID:                  suggestionID,
				FamilyID:            famUUID,
				UserID:              userUUID,
				SuggestedAccountID:  learnedAccountID,
				SuggestedCategoryID: learnedCategoryID,
			})
			if err != nil {
				return h.internal(ctx, err, "update suggestion account/category")
			}
		}
		if accountID.Valid || categoryID.Valid {
			for _, rule := range []struct {
				kind  string
				value string
			}{
				{kind: "card_hint", value: suggestion.CardHint},
				{kind: "merchant", value: suggestion.Merchant},
			} {
				if err := h.learnPrefillRule(ctx, q, famUUID, userUUID, rule.kind, rule.value, accountID, categoryID); err != nil {
					return h.internal(ctx, err, "learn prefill rule")
				}
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}

	return connect.NewResponse(&capturev1.ConfirmSuggestionResponse{
		Suggestion: h.toProtoSuggestion(updated),
	}), nil
}

func (h *Handler) getSuggestionAfterLostTransition(ctx context.Context, q db.Querier, id, familyID, userID pgtype.UUID) (db.Suggestion, error) {
	suggestion, err := q.GetSuggestion(ctx, db.GetSuggestionParams{ID: id, FamilyID: familyID, UserID: userID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return db.Suggestion{}, connect.NewError(connect.CodeNotFound, errors.New("suggestion not found"))
		}
		return db.Suggestion{}, h.internal(ctx, err, "reload suggestion after transition conflict")
	}
	return suggestion, nil
}

func (h *Handler) learnPrefillRule(ctx context.Context, q db.Querier, familyID, userID pgtype.UUID, kind, value string, accountID, categoryID pgtype.UUID) error {
	value = strings.TrimSpace(value)
	if value == "" || (!accountID.Valid && !categoryID.Valid) {
		return nil
	}

	params := db.GetPrefillRuleParams{FamilyID: familyID, UserID: userID, MatchKind: kind, MatchValue: value}
	existing, err := q.GetPrefillRule(ctx, params)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return fmt.Errorf("get existing rule: %w", err)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		_, err = q.InsertPrefillRule(ctx, db.InsertPrefillRuleParams{
			FamilyID: familyID, UserID: userID, MatchKind: kind, MatchValue: value,
			AccountID: accountID, CategoryID: categoryID,
		})
		if err == nil {
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("insert rule: %w", err)
		}
		existing, err = q.GetPrefillRule(ctx, params)
		if err != nil {
			return fmt.Errorf("get rule after conflict: %w", err)
		}
	}

	if accountID.Valid {
		existing.AccountID = accountID
	}
	if categoryID.Valid {
		existing.CategoryID = categoryID
	}
	_, err = q.UpdatePrefillRule(ctx, db.UpdatePrefillRuleParams{
		FamilyID: familyID, UserID: userID, MatchKind: kind, MatchValue: value,
		AccountID: existing.AccountID, CategoryID: existing.CategoryID,
	})
	if err != nil {
		return fmt.Errorf("update rule: %w", err)
	}
	return nil
}

func (h *Handler) DismissSuggestion(
	ctx context.Context, req *connect.Request[capturev1.DismissSuggestionRequest],
) (*connect.Response[capturev1.DismissSuggestionResponse], error) {
	claims, err := auth.Require(ctx)
	if err != nil {
		return nil, err
	}

	familyID, userID, err := h.membershipOf(ctx, claims.UserID)
	if err != nil {
		return nil, err
	}

	famUUID := pgconv.MustUUID(familyID)
	userUUID := pgconv.MustUUID(userID)

	if req.Msg.GetSuggestionId() == "" {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("suggestion_id is required"))
	}
	suggestionID, err := pgconv.UUID(req.Msg.GetSuggestionId())
	if err != nil {
		return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("invalid suggestion_id: %w", err))
	}

	var updated db.Suggestion
	err = h.tx.InTx(ctx, func(q db.Querier) error {
		suggestion, err := q.GetSuggestion(ctx, db.GetSuggestionParams{
			ID:       suggestionID,
			FamilyID: famUUID,
			UserID:   userUUID,
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return connect.NewError(connect.CodeNotFound, errors.New("suggestion not found"))
			}
			return h.internal(ctx, err, "get suggestion")
		}
		if suggestion.Status == "dismissed" {
			updated = suggestion
			return nil
		}
		if suggestion.Status != "pending" {
			return connect.NewError(connect.CodeFailedPrecondition, errors.New("suggestion is not pending"))
		}

		updated, err = q.UpdateSuggestionStatus(ctx, db.UpdateSuggestionStatusParams{
			ID:        suggestionID,
			FamilyID:  famUUID,
			UserID:    userUUID,
			Status:    "dismissed",
			DecidedAt: pgconv.TimestampFrom(h.now()),
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				current, readErr := h.getSuggestionAfterLostTransition(ctx, q, suggestionID, famUUID, userUUID)
				if readErr != nil {
					return readErr
				}
				if current.Status == "dismissed" {
					updated = current
					return nil
				}
				return connect.NewError(connect.CodeFailedPrecondition, errors.New("suggestion changed before dismissal"))
			}
			return h.internal(ctx, err, "update suggestion status")
		}
		return nil
	})
	if err != nil {
		return nil, err
	}

	return connect.NewResponse(&capturev1.DismissSuggestionResponse{
		Suggestion: h.toProtoSuggestion(updated),
	}), nil
}

func (h *Handler) ListCapturedNotifications(
	ctx context.Context, req *connect.Request[capturev1.ListCapturedNotificationsRequest],
) (*connect.Response[capturev1.ListCapturedNotificationsResponse], error) {
	claims, err := auth.Require(ctx)
	if err != nil {
		return nil, err
	}

	familyID, userID, err := h.membershipOf(ctx, claims.UserID)
	if err != nil {
		return nil, err
	}

	famUUID := pgconv.MustUUID(familyID)
	userUUID := pgconv.MustUUID(userID)

	pageSize := int(req.Msg.GetPageSize())
	if pageSize <= 0 {
		pageSize = 20
	}
	if pageSize > 100 {
		pageSize = 100
	}

	var cursorReceivedAt *time.Time
	var cursorID pgtype.UUID
	if req.Msg.GetCursor() != "" {
		cursorReceivedAt, cursorID, err = decodeCursor(req.Msg.GetCursor())
		if err != nil {
			return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("invalid cursor: %w", err))
		}
	}

	var cursorReceivedAtParam pgtype.Timestamptz
	if cursorReceivedAt != nil {
		cursorReceivedAtParam = pgconv.TimestampFrom(*cursorReceivedAt)
	}

	var cursorIDParam pgtype.UUID
	if cursorID.Valid {
		cursorIDParam = cursorID
	}

	notifications, err := h.q.ListCapturedNotifications(ctx, db.ListCapturedNotificationsParams{
		FamilyID:         famUUID,
		UserID:           userUUID,
		PageSize:         int32(pageSize),
		CursorReceivedAt: cursorReceivedAtParam,
		CursorID:         cursorIDParam,
	})
	if err != nil {
		return nil, h.internal(ctx, err, "list captured notifications")
	}

	var nextCursor string
	if len(notifications) == pageSize {
		last := notifications[len(notifications)-1]
		nextCursor = encodeCursor(last.ReceivedAt.Time, last.ID)
	}

	protoNotifications := make([]*capturev1.StoredNotification, 0, len(notifications))
	for _, n := range notifications {
		stored, err := h.toProtoStoredNotification(n, familyID, userID)
		if err != nil {
			return nil, h.internal(ctx, err, "open captured notification text")
		}
		suggestion, err := h.q.GetSuggestionByNotification(ctx, db.GetSuggestionByNotificationParams{
			NotificationID: n.ID,
			FamilyID:       famUUID,
			UserID:         userUUID,
		})
		if err == nil {
			stored.SuggestionId = pgconv.UUIDString(suggestion.ID)
			stored.Suggestion = h.toProtoSuggestion(suggestion)
			stored.Suggestion.PackageName = n.PackageName
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return nil, h.internal(ctx, err, "get notification suggestion")
		}
		protoNotifications = append(protoNotifications, stored)
	}

	return connect.NewResponse(&capturev1.ListCapturedNotificationsResponse{
		Notifications: protoNotifications,
		NextCursor:    nextCursor,
	}), nil
}

func (h *Handler) DeleteCapturedNotification(
	ctx context.Context, req *connect.Request[capturev1.DeleteCapturedNotificationRequest],
) (*connect.Response[capturev1.DeleteCapturedNotificationResponse], error) {
	claims, err := auth.Require(ctx)
	if err != nil {
		return nil, err
	}

	familyID, userID, err := h.membershipOf(ctx, claims.UserID)
	if err != nil {
		return nil, err
	}

	famUUID := pgconv.MustUUID(familyID)
	userUUID := pgconv.MustUUID(userID)

	notificationID, err := pgconv.UUID(req.Msg.GetNotificationId())
	if err != nil {
		return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Errorf("invalid notification_id: %w", err))
	}

	err = h.tx.InTx(ctx, func(q db.Querier) error {
		notif, err := q.GetCapturedNotification(ctx, db.GetCapturedNotificationParams{
			ID: notificationID, FamilyID: famUUID, UserID: userUUID,
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return connect.NewError(connect.CodeNotFound, errors.New("notification not found"))
			}
			return h.internal(ctx, err, "get notification")
		}
		if _, err := q.InsertDeletedNotificationKey(ctx, db.InsertDeletedNotificationKeyParams{
			FamilyID: famUUID, UserID: userUUID, DeviceID: notif.DeviceID, NotificationKey: notif.NotificationKey,
		}); err != nil {
			return h.internal(ctx, err, "insert deleted notification key")
		}
		deleted, err := q.DeleteCapturedNotification(ctx, db.DeleteCapturedNotificationParams{
			ID: notificationID, FamilyID: famUUID, UserID: userUUID,
		})
		if err != nil {
			return h.internal(ctx, err, "delete notification")
		}
		if deleted == 0 {
			return connect.NewError(connect.CodeNotFound, errors.New("notification not found"))
		}
		return nil
	})
	if err != nil {
		return nil, err
	}

	return connect.NewResponse(&capturev1.DeleteCapturedNotificationResponse{}), nil
}

func (h *Handler) GetCaptureSettings(
	ctx context.Context, req *connect.Request[capturev1.GetCaptureSettingsRequest],
) (*connect.Response[capturev1.GetCaptureSettingsResponse], error) {
	claims, err := auth.Require(ctx)
	if err != nil {
		return nil, err
	}

	familyID, userID, err := h.membershipOf(ctx, claims.UserID)
	if err != nil {
		return nil, err
	}

	famUUID := pgconv.MustUUID(familyID)
	userUUID := pgconv.MustUUID(userID)

	settings, err := h.q.GetCaptureSettings(ctx, db.GetCaptureSettingsParams{
		FamilyID: famUUID,
		UserID:   userUUID,
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return connect.NewResponse(&capturev1.GetCaptureSettingsResponse{
				Settings: &capturev1.CaptureSettings{
					Enabled:         false,
					AllowedPackages: []string{},
					UpdatedAt:       h.timestamp(),
				},
			}), nil
		}
		return nil, h.internal(ctx, err, "get capture settings")
	}

	return connect.NewResponse(&capturev1.GetCaptureSettingsResponse{
		Settings: &capturev1.CaptureSettings{
			Enabled:         settings.Enabled,
			AllowedPackages: settings.AllowedPackages,
			UpdatedAt:       h.timestampFromTime(settings.UpdatedAt.Time),
		},
	}), nil
}

func (h *Handler) SetCaptureSettings(
	ctx context.Context, req *connect.Request[capturev1.SetCaptureSettingsRequest],
) (*connect.Response[capturev1.SetCaptureSettingsResponse], error) {
	claims, err := auth.Require(ctx)
	if err != nil {
		return nil, err
	}

	familyID, userID, err := h.membershipOf(ctx, claims.UserID)
	if err != nil {
		return nil, err
	}
	if err := validateAllowedPackages(req.Msg.GetAllowedPackages()); err != nil {
		return nil, err
	}

	famUUID := pgconv.MustUUID(familyID)
	userUUID := pgconv.MustUUID(userID)

	settings, err := h.q.UpsertCaptureSettings(ctx, db.UpsertCaptureSettingsParams{
		FamilyID:        famUUID,
		UserID:          userUUID,
		Enabled:         req.Msg.GetEnabled(),
		AllowedPackages: req.Msg.GetAllowedPackages(),
	})
	if err != nil {
		return nil, h.internal(ctx, err, "upsert capture settings")
	}

	return connect.NewResponse(&capturev1.SetCaptureSettingsResponse{
		Settings: &capturev1.CaptureSettings{
			Enabled:         settings.Enabled,
			AllowedPackages: settings.AllowedPackages,
			UpdatedAt:       h.timestampFromTime(settings.UpdatedAt.Time),
		},
	}), nil
}

func (h *Handler) membershipOf(ctx context.Context, _ string) (familyID, userIDOut string, err error) {
	claims, err := auth.Require(ctx)
	if err != nil {
		return "", "", connect.NewError(connect.CodeUnauthenticated, errors.New("token has no usable subject"))
	}

	if claims.UserID == "" || claims.FamilyID == "" {
		return "", "", connect.NewError(connect.CodePermissionDenied, errors.New("caller has no family membership"))
	}
	if _, err := pgconv.UUID(claims.UserID); err != nil {
		return "", "", connect.NewError(connect.CodePermissionDenied, errors.New("caller has an invalid user id"))
	}
	if _, err := pgconv.UUID(claims.FamilyID); err != nil {
		return "", "", connect.NewError(connect.CodePermissionDenied, errors.New("caller has an invalid family id"))
	}

	return claims.FamilyID, claims.UserID, nil
}

var androidPackageName = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)+$`)

func validateAllowedPackages(packages []string) error {
	if len(packages) > 64 {
		return connect.NewError(connect.CodeInvalidArgument, errors.New("at most 64 packages are allowed"))
	}
	for _, pkg := range packages {
		if len([]rune(pkg)) > 255 || !androidPackageName.MatchString(pkg) {
			return connect.NewError(connect.CodeInvalidArgument, errors.New("invalid Android package name"))
		}
	}
	return nil
}

func (h *Handler) sealText(ctx context.Context, text, familyID, userID, notificationKey, field string) []byte {
	if text == "" {
		return nil
	}
	famUUID := pgconv.MustUUID(familyID)
	userUUID := pgconv.MustUUID(userID)
	owner := crypto.Owner("capture", pgconv.UUIDString(famUUID), pgconv.UUIDString(userUUID), notificationKey, field)
	sealed, err := h.box.Seal(text, owner)
	if err != nil {
		h.log.Warn("seal text failed", slog.String("error", err.Error()), slog.String("field", field))
		return nil
	}
	return sealed
}

func (h *Handler) internal(ctx context.Context, err error, what string) error {
	return rpc.Internal(ctx, h.log, err, what)
}

func (h *Handler) timestamp() *timestamppb.Timestamp {
	return timestamppb.New(h.now())
}

func (h *Handler) timestampFromTime(t time.Time) *timestamppb.Timestamp {
	return timestamppb.New(t)
}

func (h *Handler) timestampFromTimePtr(t pgtype.Timestamptz) *timestamppb.Timestamp {
	if !t.Valid {
		return nil
	}
	return timestamppb.New(t.Time)
}

func (h *Handler) toProtoSuggestion(s db.Suggestion) *capturev1.Suggestion {
	var suggestedAccountID, suggestedCategoryID, financeTransactionID string
	if s.SuggestedAccountID.Valid {
		suggestedAccountID = pgconv.UUIDString(s.SuggestedAccountID)
	}
	if s.SuggestedCategoryID.Valid {
		suggestedCategoryID = pgconv.UUIDString(s.SuggestedCategoryID)
	}
	if s.FinanceTransactionID.Valid {
		financeTransactionID = pgconv.UUIDString(s.FinanceTransactionID)
	}

	return &capturev1.Suggestion{
		Id:             pgconv.UUIDString(s.ID),
		NotificationId: pgconv.UUIDString(s.NotificationID),
		Status:         statusToProto(s.Status),
		Amount: &capturev1.Money{
			AmountMinor:  s.AmountMinor,
			CurrencyCode: s.CurrencyCode,
		},
		Direction:            directionToProto(s.Direction),
		Merchant:             s.Merchant,
		CardHint:             s.CardHint,
		Balance:              h.toProtoMoney(s.BalanceMinor, s.BalanceCurrencyCode),
		ParserId:             s.ParserID,
		OccurredAt:           h.timestampFromTime(s.OccurredAt.Time),
		SuggestedAccountId:   suggestedAccountID,
		SuggestedCategoryId:  suggestedCategoryID,
		FinanceTransactionId: financeTransactionID,
		PackageName:          "",
		CreatedAt:            h.timestampFromTime(s.CreatedAt.Time),
		DecidedAt:            h.timestampFromTimePtr(s.DecidedAt),
	}
}

func (h *Handler) toProtoStoredNotification(n db.CapturedNotification, familyID, userID string) (*capturev1.StoredNotification, error) {
	stored := &capturev1.StoredNotification{
		Id:          pgconv.UUIDString(n.ID),
		DeviceId:    n.DeviceID,
		PackageName: n.PackageName,
		PostedAt:    h.timestampFromTime(n.PostedAt.Time),
		ReceivedAt:  h.timestampFromTime(n.ReceivedAt.Time),
		TextPurged:  n.TitleSealed == nil && n.TextSealed == nil,
	}
	if stored.TextPurged {
		return stored, nil
	}
	owner := crypto.Owner("capture", familyID, userID, n.NotificationKey, "title")
	if len(n.TitleSealed) > 0 {
		title, err := h.box.Open(n.TitleSealed, owner)
		if err != nil {
			return nil, fmt.Errorf("open notification title: %w", err)
		}
		stored.Title = title
	}
	owner = crypto.Owner("capture", familyID, userID, n.NotificationKey, "text")
	if len(n.TextSealed) > 0 {
		text, err := h.box.Open(n.TextSealed, owner)
		if err != nil {
			return nil, fmt.Errorf("open notification text: %w", err)
		}
		stored.Text = text
	}
	return stored, nil
}

func (h *Handler) toProtoMoney(amountMinor *int64, currencyCode *string) *capturev1.Money {
	if amountMinor == nil || currencyCode == nil {
		return nil
	}
	return &capturev1.Money{
		AmountMinor:  *amountMinor,
		CurrencyCode: *currencyCode,
	}
}

func statusToProto(s string) capturev1.SuggestionStatus {
	switch s {
	case "pending":
		return capturev1.SuggestionStatus_SUGGESTION_STATUS_PENDING
	case "confirmed":
		return capturev1.SuggestionStatus_SUGGESTION_STATUS_CONFIRMED
	case "dismissed":
		return capturev1.SuggestionStatus_SUGGESTION_STATUS_DISMISSED
	default:
		return capturev1.SuggestionStatus_SUGGESTION_STATUS_UNSPECIFIED
	}
}

func directionToProto(d string) capturev1.Direction {
	switch d {
	case "debit":
		return capturev1.Direction_DIRECTION_DEBIT
	case "credit":
		return capturev1.Direction_DIRECTION_CREDIT
	default:
		return capturev1.Direction_DIRECTION_UNSPECIFIED
	}
}

func encodeCursor(occurredAt time.Time, id pgtype.UUID) string {
	payload := occurredAt.UTC().Format(time.RFC3339Nano) + ":" + pgconv.UUIDString(id)
	return base64.RawURLEncoding.EncodeToString([]byte(payload))
}

func decodeCursor(s string) (*time.Time, pgtype.UUID, error) {
	payload, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		return nil, pgtype.UUID{}, fmt.Errorf("decode cursor: %w", err)
	}
	decoded := string(payload)
	separator := strings.LastIndexByte(decoded, ':')
	if separator < 0 {
		return nil, pgtype.UUID{}, errors.New("invalid cursor format")
	}
	t, err := time.Parse(time.RFC3339Nano, decoded[:separator])
	if err != nil {
		return nil, pgtype.UUID{}, err
	}
	id, err := pgconv.UUID(decoded[separator+1:])
	if err != nil {
		return nil, pgtype.UUID{}, err
	}
	if !id.Valid {
		return nil, pgtype.UUID{}, errors.New("invalid cursor id")
	}
	return &t, id, nil
}

type withoutTx struct{ q db.Querier }

func (w withoutTx) InTx(_ context.Context, fn func(db.Querier) error) error { return fn(w.q) }

type noopBus struct{}

func (noopBus) Publish(_ context.Context, _ string, _ any) error { return nil }

var (
	_ capturev1connect.CaptureServiceHandler = (*Handler)(nil)
)
