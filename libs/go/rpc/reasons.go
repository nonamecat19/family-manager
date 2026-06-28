package rpc

import (
	"errors"
	"strconv"
	"strings"

	"connectrpc.com/connect"
)

const (
	ReasonNoFamily                      = "no_family"
	ReasonNameRequired                  = "name_required"
	ReasonTextTooLong                   = "text_too_long"
	ReasonAlreadyInFamily               = "already_in_family"
	ReasonWrongFamily                   = "wrong_family"
	ReasonAdminRequired                 = "admin_required"
	ReasonCannotRemoveSelf              = "cannot_remove_self"
	ReasonLastAdmin                     = "last_admin"
	ReasonInvalidEmail                  = "invalid_email"
	ReasonInvitationTokenRequired       = "invitation_token_required"
	ReasonInvitationNotPending          = "invitation_not_pending"
	ReasonInvitationExpired             = "invitation_expired"
	ReasonUnsupportedLocale             = "unsupported_locale"
	ReasonFinanceNotSetUp               = "finance_not_set_up"
	ReasonSystemCategory                = "system_category"
	ReasonAccountHasTransactions        = "account_has_transactions"
	ReasonGroupNotEmpty                 = "group_not_empty"
	ReasonCategoryHasTransactions       = "category_has_transactions"
	ReasonAccountArchived               = "account_archived"
	ReasonNameTaken                     = "name_taken"
	ReasonInstallmentNotActive          = "installment_not_active"
	ReasonInstallmentHasPayments        = "installment_has_payments"
	ReasonSubscriptionNotActive         = "subscription_not_active"
	ReasonSubscriptionHasPayments       = "subscription_has_payments"
	ReasonDueDateChanged                = "due_date_changed"
	ReasonInvestmentHasContributions    = "investment_has_contributions"
	ReasonTransferNotEditable           = "transfer_not_editable"
	ReasonLabelRequired                 = "label_required"
	ReasonAmountNotPositive             = "amount_not_positive"
	ReasonAmountRequired                = "amount_required"
	ReasonAmountNegative                = "amount_negative"
	ReasonInvalidDate                   = "invalid_date"
	ReasonEndBeforeNextDue              = "end_before_next_due"
	ReasonMonthAlreadyPaid              = "month_already_paid"
	ReasonInvalidDayOfMonth             = "invalid_day_of_month"
	ReasonBudgetTargetRequired          = "budget_target_required"
	ReasonMemberNotInFamily             = "member_not_in_family"
	ReasonCategoryKindMismatch          = "category_kind_mismatch"
	ReasonReassignTargetSame            = "reassign_target_same"
	ReasonTransferSameAccount           = "transfer_same_account"
	ReasonReceivedAmountRequired        = "received_amount_required"
	ReasonInvalidCurrency               = "invalid_currency"
	ReasonMonthsOutOfRange              = "months_out_of_range"
	ReasonBudgetCurrency                = "budget_currency"
	ReasonCurrencyMismatch              = "currency_mismatch"
	ReasonAccountCurrencyRequired       = "account_currency_required"
	ReasonInvalidTimezone               = "invalid_timezone"
	ReasonInvalidPeriod                 = "invalid_period"
	ReasonTitleRequired                 = "title_required"
	ReasonCategoryRequired              = "category_required"
	ReasonCommentRequired               = "comment_required"
	ReasonRatingOutOfRange              = "rating_out_of_range"
	ReasonImageRequired                 = "image_required"
	ReasonImageTooLarge                 = "image_too_large"
	ReasonSubcategoryMismatch           = "subcategory_mismatch"
	ReasonUnsupportedImageType          = "unsupported_image_type"
	ReasonTooManyBasketItems            = "too_many_basket_items"
	ReasonTooManyIngredients            = "too_many_ingredients"
	ReasonTooManySteps                  = "too_many_steps"
	ReasonTasksNotSetUp                 = "tasks_not_set_up"
	ReasonMembershipStale               = "membership_stale"
	ReasonGoogleNotConfigured           = "google_not_configured"
	ReasonGoogleScopeMissing            = "google_scope_missing"
	ReasonGoogleOfflineAccessMissing    = "google_offline_access_missing"
	ReasonGoogleNotConnected            = "google_not_connected"
	ReasonGoogleReauthorizationRequired = "google_reauthorization_required"
	reasonNotFoundSuffix                = "_not_found"
	ParamField                          = "field"
	ParamMax                            = "max"
)

func NotFound(entity string) *connect.Error {
	reason := strings.ReplaceAll(strings.ToLower(entity), " ", "_") + reasonNotFoundSuffix
	return NewError(connect.CodeNotFound, reason, errors.New(entity+" not found"), nil)
}

func TooLong(field string, max int, err error) *connect.Error {
	return NewError(connect.CodeInvalidArgument, ReasonTextTooLong, err,
		map[string]string{ParamField: field, ParamMax: strconv.Itoa(max)})
}
