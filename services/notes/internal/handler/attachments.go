package handler

import (
	"context"
	"errors"
	"fmt"
	"io"
	"time"

	"connectrpc.com/connect"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/attachments"
	"github.com/nnc/family-manager/services/notes/internal/convert"
)

type AttachmentStore interface {
	PresignPut(ctx context.Context, key string, expires time.Duration, size int64) (string, error)
	PresignGet(ctx context.Context, key string, expires time.Duration, contentType, disposition string) (string, error)
	Put(ctx context.Context, key string, r io.Reader, size int64, contentType string) error
	Size(ctx context.Context, key string) (int64, bool, error)
	Head(ctx context.Context, key string, n int) ([]byte, error)
	Copy(ctx context.Context, from, to string) error
	Delete(ctx context.Context, key string) error
}

type h3StoreError struct {
	err error
}

func (e h3StoreError) Error() string {
	return ErrStorageUnavailable.Error() + ": " + e.err.Error()
}

func (e h3StoreError) Unwrap() []error {
	return []error{ErrStorageUnavailable, e.err}
}

func h3Stored(err error) error {
	if err == nil {
		return nil
	}
	return h3StoreError{err: err}
}

func (h *Handler) h3Storage() (AttachmentStore, error) {
	if h.attachments == nil {
		return nil, StorageNotConfigured()
	}
	return h.attachments, nil
}

func (h *Handler) CreateAttachmentUpload(ctx context.Context, req *connect.Request[notesv1.CreateAttachmentUploadRequest]) (*connect.Response[notesv1.CreateAttachmentUploadResponse], error) {
	store, err := h.h3Storage()
	if err != nil {
		return nil, err
	}
	var out *notesv1.CreateAttachmentUploadResponse
	err = h.h3InTx(ctx, false, func(tx pgx.Tx) error {
		resp, err := h.h3CreateAttachmentUpload(ctx, tx, store, req.Msg)
		out = resp
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "create attachment upload")
	}
	return connect.NewResponse(out), nil
}

func (h *Handler) h3CreateAttachmentUpload(ctx context.Context, tx pgx.Tx, store AttachmentStore,
	req *notesv1.CreateAttachmentUploadRequest) (*notesv1.CreateAttachmentUploadResponse, error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	user, err := h3RequireUser(caller)
	if err != nil {
		return nil, err
	}
	fileName, err := attachments.FileName(req.GetFileName())
	if err != nil {
		return nil, InvalidArgument(err.Error())
	}
	contentType, err := attachments.Type(req.GetContentType())
	if err != nil {
		return nil, InvalidArgument(err.Error())
	}
	size, err := attachments.Size(req.GetSizeBytes())
	if err != nil {
		return nil, InvalidArgument(err.Error())
	}
	clientUploadID, err := attachments.ClientUploadID(req.GetClientUploadId())
	if err != nil {
		return nil, InvalidArgument(err.Error())
	}
	seen, err := h3EditableNote(ctx, tx, caller, req.GetNoteId())
	if err != nil {
		return nil, err
	}
	attachment, err := h3Begin(ctx, db.New(tx), caller.FamilyID, caller.Family(), seen.note.ID, user,
		fileName, contentType, size, clientUploadID)
	if err != nil {
		return nil, err
	}
	if attachment.UploadKey == nil {
		return nil, fmt.Errorf("attachment %d has no upload key", attachment.ID)
	}
	link, err := store.PresignPut(ctx, *attachment.UploadKey, attachments.UploadValid, int64(attachment.SizeBytes))
	if err != nil {
		return nil, h3Stored(err)
	}
	return &notesv1.CreateAttachmentUploadResponse{
		Attachment: convert.Attachment(attachment),
		UploadUrl:  link,
		ExpiresAt:  h3Timestamp(h.now().Add(attachments.UploadValid)),
	}, nil
}

func h3Begin(ctx context.Context, q *db.Queries, family pgtype.UUID, familyText string, noteID int64, user pgtype.UUID,
	fileName, contentType string, size int32, clientUploadID string) (db.NoteAttachment, error) {
	object := uuid.NewString()
	objectKey := familyText + "/" + fmt.Sprint(noteID) + "/" + object
	uploadKey := "uploads/" + object
	if clientUploadID == "" {
		row, err := q.AttachmentInsert(ctx, db.AttachmentInsertParams{
			FamilyID: family, NoteID: &noteID, UserID: user, FileName: fileName, ContentType: contentType,
			SizeBytes: size, ObjectKey: objectKey, UploadKey: &uploadKey,
		})
		if err != nil {
			return db.NoteAttachment{}, fmt.Errorf("insert attachment: %w", err)
		}
		return row, nil
	}
	pendingParams := db.AttachmentPendingParams{FamilyID: family, UserID: user, NoteID: &noteID, ClientUploadID: &clientUploadID}
	pending, err := q.AttachmentPending(ctx, pendingParams)
	if err != nil {
		return db.NoteAttachment{}, fmt.Errorf("find pending upload: %w", err)
	}
	if len(pending) == 0 {
		inserted, err := q.AttachmentInsertPending(ctx, db.AttachmentInsertPendingParams{
			FamilyID: family, NoteID: &noteID, UserID: user, FileName: fileName, ContentType: contentType,
			SizeBytes: size, ObjectKey: objectKey, UploadKey: &uploadKey, ClientUploadID: &clientUploadID,
		})
		if err != nil {
			return db.NoteAttachment{}, fmt.Errorf("insert pending upload: %w", err)
		}
		if len(inserted) > 0 {
			return inserted[0], nil
		}
		pending, err = q.AttachmentPending(ctx, pendingParams)
		if err != nil {
			return db.NoteAttachment{}, fmt.Errorf("find pending upload: %w", err)
		}
		if len(pending) == 0 {
			return db.NoteAttachment{}, errors.New("a pending upload vanished while it was being reused")
		}
	}
	existing := pending[0]
	if existing.FileName != fileName || existing.ContentType != contentType || existing.SizeBytes != size {
		return db.NoteAttachment{}, InvalidArgument("client_upload_id was already used for another file")
	}
	return existing, nil
}

func (h *Handler) ConfirmAttachmentUpload(ctx context.Context, req *connect.Request[notesv1.ConfirmAttachmentUploadRequest]) (*connect.Response[notesv1.ConfirmAttachmentUploadResponse], error) {
	store, err := h.h3Storage()
	if err != nil {
		return nil, err
	}
	var attachment db.NoteAttachment
	err = h.h3InTx(ctx, true, func(tx pgx.Tx) error {
		found, err := h.h3Confirmable(ctx, tx, req.Msg.GetAttachmentId())
		attachment = found
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "confirm attachment upload")
	}
	if !attachment.ConfirmedAt.Valid {
		uploaded, err := h3Uploaded(ctx, store, attachment)
		if err != nil {
			return nil, h.Fail(ctx, err, "confirm attachment upload")
		}
		if !uploaded {
			return nil, FailedPrecondition("nothing has been uploaded yet")
		}
		if err := h3Verify(ctx, store, attachment); err != nil {
			return nil, h.Fail(ctx, err, "confirm attachment upload")
		}
	}
	var confirmed db.NoteAttachment
	err = h.h3InTx(ctx, false, func(tx pgx.Tx) error {
		found, err := h.h3Confirmable(ctx, tx, req.Msg.GetAttachmentId())
		if err != nil {
			return err
		}
		q := db.New(tx)
		if err := q.AttachmentMarkConfirmed(ctx, found.ID); err != nil {
			return fmt.Errorf("mark attachment confirmed: %w", err)
		}
		rows, err := q.AttachmentFind(ctx, db.AttachmentFindParams{ID: found.ID, FamilyID: found.FamilyID})
		if err != nil {
			return fmt.Errorf("reload attachment: %w", err)
		}
		if len(rows) == 0 {
			return fmt.Errorf("attachment %d vanished while it was confirmed", found.ID)
		}
		confirmed = rows[0]
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "confirm attachment upload")
	}
	return connect.NewResponse(&notesv1.ConfirmAttachmentUploadResponse{Attachment: convert.Attachment(confirmed)}), nil
}

func (h *Handler) h3Confirmable(ctx context.Context, tx pgx.Tx, rawID string) (db.NoteAttachment, error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return db.NoteAttachment{}, err
	}
	attachment, err := h3Attachment(ctx, tx, caller, rawID)
	if err != nil {
		return db.NoteAttachment{}, err
	}
	user, err := h3RequireUser(caller)
	if err != nil {
		return db.NoteAttachment{}, err
	}
	if attachment.UploadedByUserID != user {
		return db.NoteAttachment{}, h3AttachmentMissing()
	}
	if _, err := h3EditableNote(ctx, tx, caller, fmt.Sprint(*attachment.NoteID)); err != nil {
		return db.NoteAttachment{}, err
	}
	return attachment, nil
}

func h3AttachmentMissing() error {
	return NotFound("that attachment does not exist")
}

func h3Attachment(ctx context.Context, tx pgx.Tx, caller Caller, rawID string) (db.NoteAttachment, error) {
	id, err := h3ParseID(rawID, "attachment_id")
	if err != nil {
		return db.NoteAttachment{}, err
	}
	rows, err := db.New(tx).AttachmentFind(ctx, db.AttachmentFindParams{ID: id, FamilyID: caller.FamilyID})
	if err != nil {
		return db.NoteAttachment{}, fmt.Errorf("find attachment: %w", err)
	}
	if len(rows) == 0 || rows[0].NoteID == nil {
		return db.NoteAttachment{}, h3AttachmentMissing()
	}
	return rows[0], nil
}

func h3UploadKey(attachment db.NoteAttachment) (string, error) {
	if attachment.UploadKey == nil {
		return "", fmt.Errorf("attachment %d has no upload key", attachment.ID)
	}
	return *attachment.UploadKey, nil
}

func h3Uploaded(ctx context.Context, store AttachmentStore, attachment db.NoteAttachment) (bool, error) {
	if attachment.ConfirmedAt.Valid {
		return true, nil
	}
	uploadKey, err := h3UploadKey(attachment)
	if err != nil {
		return false, err
	}
	_, found, err := store.Size(ctx, uploadKey)
	if err != nil {
		return false, h3Stored(err)
	}
	if found {
		return true, nil
	}
	return h3VerifiedEarlier(ctx, store, attachment)
}

func h3VerifiedEarlier(ctx context.Context, store AttachmentStore, attachment db.NoteAttachment) (bool, error) {
	size, found, err := store.Size(ctx, attachment.ObjectKey)
	if err != nil {
		return false, h3Stored(err)
	}
	if !found || size != int64(attachment.SizeBytes) {
		return false, nil
	}
	header, err := store.Head(ctx, attachment.ObjectKey, attachments.HeaderBytes)
	if err != nil {
		return false, h3Stored(err)
	}
	return attachments.LooksLike(attachment.ContentType, header), nil
}

func h3Verify(ctx context.Context, store AttachmentStore, attachment db.NoteAttachment) error {
	if attachment.ConfirmedAt.Valid {
		return nil
	}
	uploadKey, err := h3UploadKey(attachment)
	if err != nil {
		return err
	}
	_, found, err := store.Size(ctx, uploadKey)
	if err != nil {
		return h3Stored(err)
	}
	if !found {
		earlier, err := h3VerifiedEarlier(ctx, store, attachment)
		if err != nil {
			return err
		}
		if earlier {
			return nil
		}
	}
	if err := store.Copy(ctx, uploadKey, attachment.ObjectKey); err != nil {
		return h3Stored(err)
	}
	stored, found, err := store.Size(ctx, attachment.ObjectKey)
	if err != nil {
		return h3Stored(err)
	}
	matches := found && stored == int64(attachment.SizeBytes)
	if matches {
		header, err := store.Head(ctx, attachment.ObjectKey, attachments.HeaderBytes)
		if err != nil {
			return h3Stored(err)
		}
		matches = attachments.LooksLike(attachment.ContentType, header)
	}
	if !matches {
		if err := store.Delete(ctx, attachment.ObjectKey); err != nil {
			return h3Stored(err)
		}
		if err := store.Delete(ctx, uploadKey); err != nil {
			return h3Stored(err)
		}
		return InvalidArgument("the uploaded file does not match the declared size and type")
	}
	if err := store.Delete(ctx, uploadKey); err != nil {
		return h3Stored(err)
	}
	return nil
}

func (h *Handler) ListAttachments(ctx context.Context, req *connect.Request[notesv1.ListAttachmentsRequest]) (*connect.Response[notesv1.ListAttachmentsResponse], error) {
	out := &notesv1.ListAttachmentsResponse{Attachments: []*notesv1.Attachment{}}
	err := h.h3InTx(ctx, true, func(tx pgx.Tx) error {
		caller, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		seen, err := h3VisibleNote(ctx, tx, caller, req.Msg.GetNoteId())
		if err != nil {
			return err
		}
		noteID := seen.note.ID
		rows, err := db.New(tx).AttachmentsOnNote(ctx, &noteID)
		if err != nil {
			return fmt.Errorf("list attachments: %w", err)
		}
		for _, row := range rows {
			out.Attachments = append(out.Attachments, convert.Attachment(row))
		}
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "list attachments")
	}
	return connect.NewResponse(out), nil
}

func (h *Handler) GetAttachmentUrl(ctx context.Context, req *connect.Request[notesv1.GetAttachmentUrlRequest]) (*connect.Response[notesv1.GetAttachmentUrlResponse], error) {
	store, err := h.h3Storage()
	if err != nil {
		return nil, err
	}
	var out *notesv1.GetAttachmentUrlResponse
	err = h.h3InTx(ctx, true, func(tx pgx.Tx) error {
		caller, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		attachment, err := h3Attachment(ctx, tx, caller, req.Msg.GetAttachmentId())
		if err != nil {
			return err
		}
		if !attachment.ConfirmedAt.Valid {
			return h3AttachmentMissing()
		}
		visible, err := h3CanSee(ctx, tx, caller, *attachment.NoteID)
		if err != nil {
			return err
		}
		if !visible {
			return h3AttachmentMissing()
		}
		link, err := store.PresignGet(ctx, attachment.ObjectKey, attachments.LinkValid, attachment.ContentType,
			attachments.Disposition(attachment.ContentType, attachment.FileName))
		if err != nil {
			return h3Stored(err)
		}
		out = &notesv1.GetAttachmentUrlResponse{Url: link, ExpiresAt: h3Timestamp(h.now().Add(attachments.LinkValid))}
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "get attachment url")
	}
	return connect.NewResponse(out), nil
}
