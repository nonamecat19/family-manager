package rpc

import (
	"errors"
	"strconv"
	"strings"

	"connectrpc.com/connect"
)

const (
	ReasonNoFamily                = "no_family"
	ReasonNameRequired            = "name_required"
	ReasonTextTooLong             = "text_too_long"
	ReasonAlreadyInFamily         = "already_in_family"
	ReasonWrongFamily             = "wrong_family"
	ReasonAdminRequired           = "admin_required"
	ReasonCannotRemoveSelf        = "cannot_remove_self"
	ReasonLastAdmin               = "last_admin"
	ReasonInvalidEmail            = "invalid_email"
	ReasonInvitationTokenRequired = "invitation_token_required"
	ReasonInvitationNotPending    = "invitation_not_pending"
	ReasonInvitationExpired       = "invitation_expired"
	ReasonUnsupportedLocale       = "unsupported_locale"
	ReasonFinanceNotSetUp         = "finance_not_set_up"
	reasonNotFoundSuffix          = "_not_found"
	ParamField                    = "field"
	ParamMax                      = "max"
)

func NotFound(entity string) *connect.Error {
	reason := strings.ReplaceAll(strings.ToLower(entity), " ", "_") + reasonNotFoundSuffix
	return NewError(connect.CodeNotFound, reason, errors.New(entity+" not found"), nil)
}

func TooLong(field string, max int, err error) *connect.Error {
	return NewError(connect.CodeInvalidArgument, ReasonTextTooLong, err,
		map[string]string{ParamField: field, ParamMax: strconv.Itoa(max)})
}
