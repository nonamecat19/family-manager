package handler

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strconv"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
)

const (
	ReasonNoFamily                = rpc.ReasonNoFamily
	ReasonMembershipStale         = rpc.ReasonMembershipStale
	ReasonMemberNotInFamily       = rpc.ReasonMemberNotInFamily
	ReasonNoteNotFound            = "note_not_found"
	ReasonNotebookNotFound        = "notebook_not_found"
	ReasonNoteVersionNotFound     = "note_version_not_found"
	ReasonShareNotFound           = "share_not_found"
	ReasonCommentNotFound         = "comment_not_found"
	ReasonViewOnly                = "view_only"
	ReasonOwnerRequired           = "owner_required"
	ReasonAlreadyOwner            = "already_owner"
	ReasonNameRequired            = rpc.ReasonNameRequired
	ReasonTitleRequired           = "title_required"
	ReasonCommentRequired         = "comment_required"
	ReasonQueryRequired           = "query_required"
	ReasonTextTooLong             = rpc.ReasonTextTooLong
	ReasonNoteChanged             = "note_changed"
	ReasonNoteNotTrashed          = "note_not_trashed"
	ReasonImageRequired           = "image_required"
	ReasonImageTooLarge           = "image_too_large"
	ReasonUnsupportedImageType    = "unsupported_image_type"
	ReasonImageStorageUnavailable = "image_storage_unavailable"

	ParamField = rpc.ParamField
	ParamMax   = rpc.ParamMax
)

var reasonCodes = map[string]connect.Code{
	ReasonNoFamily:                connect.CodeFailedPrecondition,
	ReasonMembershipStale:         connect.CodeFailedPrecondition,
	ReasonMemberNotInFamily:       connect.CodeFailedPrecondition,
	ReasonNoteNotFound:            connect.CodeNotFound,
	ReasonNotebookNotFound:        connect.CodeNotFound,
	ReasonNoteVersionNotFound:     connect.CodeNotFound,
	ReasonShareNotFound:           connect.CodeNotFound,
	ReasonCommentNotFound:         connect.CodeNotFound,
	ReasonViewOnly:                connect.CodePermissionDenied,
	ReasonOwnerRequired:           connect.CodePermissionDenied,
	ReasonAlreadyOwner:            connect.CodeInvalidArgument,
	ReasonNameRequired:            connect.CodeInvalidArgument,
	ReasonTitleRequired:           connect.CodeInvalidArgument,
	ReasonCommentRequired:         connect.CodeInvalidArgument,
	ReasonQueryRequired:           connect.CodeInvalidArgument,
	ReasonTextTooLong:             connect.CodeInvalidArgument,
	ReasonNoteChanged:             connect.CodeFailedPrecondition,
	ReasonNoteNotTrashed:          connect.CodeFailedPrecondition,
	ReasonImageRequired:           connect.CodeInvalidArgument,
	ReasonImageTooLarge:           connect.CodeInvalidArgument,
	ReasonUnsupportedImageType:    connect.CodeInvalidArgument,
	ReasonImageStorageUnavailable: connect.CodeUnavailable,
}

func ReasonCode(reason string) (connect.Code, bool) {
	code, ok := reasonCodes[reason]
	return code, ok
}

func Reasons() map[string]connect.Code {
	out := make(map[string]connect.Code, len(reasonCodes))
	for reason, code := range reasonCodes {
		out[reason] = code
	}
	return out
}

func Refuse(reason, message string) *connect.Error {
	return RefuseWith(reason, message, nil)
}

func RefuseWith(reason, message string, params map[string]string) *connect.Error {
	code, ok := reasonCodes[reason]
	if !ok {
		panic(fmt.Sprintf("handler: reason %q is not in the notes reason table", reason))
	}
	return rpc.NewError(code, reason, errors.New(message), params)
}

func TooLong(field string, maxRunes int, message string) *connect.Error {
	return RefuseWith(ReasonTextTooLong, message, map[string]string{
		ParamField: field,
		ParamMax:   strconv.Itoa(maxRunes),
	})
}

func Plain(code connect.Code, message string) *connect.Error {
	return connect.NewError(code, errors.New(message))
}

func InvalidArgument(message string) *connect.Error {
	return Plain(connect.CodeInvalidArgument, message)
}

func NotFound(message string) *connect.Error {
	return Plain(connect.CodeNotFound, message)
}

func FailedPrecondition(message string) *connect.Error {
	return Plain(connect.CodeFailedPrecondition, message)
}

func PermissionDenied(message string) *connect.Error {
	return Plain(connect.CodePermissionDenied, message)
}

func Unavailable(message string) *connect.Error {
	return Plain(connect.CodeUnavailable, message)
}

func NoteNotFound() *connect.Error {
	return Refuse(ReasonNoteNotFound, "that note does not exist")
}

func NotebookNotFound() *connect.Error {
	return Refuse(ReasonNotebookNotFound, "that notebook does not exist")
}

func NoteVersionNotFound() *connect.Error {
	return Refuse(ReasonNoteVersionNotFound, "that version does not exist")
}

func ShareNotFound() *connect.Error {
	return Refuse(ReasonShareNotFound, "share not found")
}

func CommentNotFound() *connect.Error {
	return Refuse(ReasonCommentNotFound, "comment not found")
}

func StorageUnavailable() *connect.Error {
	return Refuse(ReasonImageStorageUnavailable, "file storage is unavailable")
}

func StorageNotConfigured() *connect.Error {
	return Refuse(ReasonImageStorageUnavailable, "file storage is not configured on this server")
}

var ErrStorageUnavailable = errors.New("notes: file storage is unavailable")

func (h *Handler) Fail(ctx context.Context, err error, what string) error {
	if err == nil {
		return nil
	}
	var cerr *connect.Error
	if errors.As(err, &cerr) {
		return cerr
	}
	if errors.Is(err, ErrStorageUnavailable) {
		h.log.WarnContext(ctx, what, slog.String("error", err.Error()))
		return StorageUnavailable()
	}
	return rpc.Internal(ctx, h.log, err, what)
}
