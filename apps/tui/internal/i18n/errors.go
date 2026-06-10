package i18n

import (
	"context"
	"errors"
	"strings"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/apps/tui/internal/session"
)

type shown string

func (s shown) Error() string { return string(s) }

func (p Printer) Error(key Key, args ...any) error { return shown(p.T(key, args...)) }

func (p Printer) Describe(err error) string {
	var remote *connect.Error
	switch {
	case errors.Is(err, session.ErrDenied):
		return p.T(Denied)
	case errors.Is(err, session.ErrExpired):
		return p.T(Expired)
	case errors.Is(err, session.ErrLoggedOut):
		return p.T(SessionEnded)
	case errors.Is(err, context.Canceled):
		return p.T(Cancelled)
	case errors.As(err, &remote):
		return p.remote(remote)
	default:
		return err.Error()
	}
}

func (p Printer) remote(err *connect.Error) string {
	switch err.Code() {
	case connect.CodeCanceled:
		return p.T(Cancelled)
	case connect.CodeUnavailable, connect.CodeDeadlineExceeded:
		return p.T(Unreachable)
	case connect.CodeResourceExhausted:
		return p.T(TooMany)
	case connect.CodeUnauthenticated:
		return p.T(SessionEnded)
	case connect.CodeNotFound:
		return p.T(NotFound)
	case connect.CodePermissionDenied:
		return p.T(Forbidden)
	}
	message := p.T(Failed)
	if _, ref, ok := strings.Cut(err.Message(), "(ref "); ok {
		if ref, _, ok = strings.Cut(ref, ")"); ok {
			message += " " + p.T(Reference, ref)
		}
	}
	return message
}
