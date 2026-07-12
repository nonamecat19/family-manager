package rpc

import (
	"fmt"
	"unicode/utf8"

	"connectrpc.com/connect"
)

func Invalid(format string, args ...any) error {
	return connect.NewError(connect.CodeInvalidArgument, fmt.Errorf(format, args...))
}

func Reject(reason string, params map[string]string, format string, args ...any) error {
	return NewError(connect.CodeInvalidArgument, reason, fmt.Errorf(format, args...), params)
}

func RequireRunes(field, value string, max int) error {
	if utf8.RuneCountInString(value) > max {
		return TooLong(field, max, fmt.Errorf("%s must be at most %d characters", field, max))
	}
	return nil
}
