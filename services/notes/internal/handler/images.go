package handler

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"strconv"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/attachments"
)

func (h *Handler) UploadNoteImage(ctx context.Context, req *connect.Request[notesv1.UploadNoteImageRequest]) (*connect.Response[notesv1.UploadNoteImageResponse], error) {
	store, err := h.h3Storage()
	if err != nil {
		return nil, err
	}
	data := req.Msg.GetImage()
	contentType, extension, err := attachments.ValidateImage(req.Msg.GetContentType(), data)
	if err != nil {
		var rejected *attachments.Rejected
		if errors.As(err, &rejected) {
			return nil, Refuse(rejected.Reason, rejected.Message)
		}
		return nil, h.Fail(ctx, err, "upload note image")
	}
	var out *notesv1.UploadNoteImageResponse
	err = h.h3InTx(ctx, false, func(tx pgx.Tx) error {
		caller, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		seen, err := h3EditableNote(ctx, tx, caller, req.Msg.GetNoteId())
		if err != nil {
			return err
		}
		user, err := h3RequireUser(caller)
		if err != nil {
			return err
		}
		noteID := seen.note.ID
		key := attachments.ImageKey(caller.Family(), noteID, data, extension)
		q := db.New(tx)
		existing, err := q.AttachmentKept(ctx, db.AttachmentKeptParams{NoteID: &noteID, ObjectKey: key})
		if err != nil {
			return fmt.Errorf("find kept image: %w", err)
		}
		if len(existing) > 0 {
			out = &notesv1.UploadNoteImageResponse{ImageUrl: "attachment:" + strconv.FormatInt(existing[0].ID, 10)}
			return nil
		}
		if err := store.Put(ctx, key, bytes.NewReader(data), int64(len(data)), contentType); err != nil {
			return h3Stored(err)
		}
		kept, err := q.AttachmentInsert(ctx, db.AttachmentInsertParams{
			FamilyID: caller.FamilyID, NoteID: &noteID, UserID: user, FileName: "image" + extension,
			ContentType: contentType, SizeBytes: int32(len(data)), ObjectKey: key, Confirmed: true,
		})
		if err != nil {
			return fmt.Errorf("insert image attachment: %w", err)
		}
		out = &notesv1.UploadNoteImageResponse{ImageUrl: "attachment:" + strconv.FormatInt(kept.ID, 10)}
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "upload note image")
	}
	return connect.NewResponse(out), nil
}
