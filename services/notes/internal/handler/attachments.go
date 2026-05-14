package handler

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strconv"
	"time"

	"connectrpc.com/connect"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/types/known/timestamppb"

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

type storeError struct {
	err error
}

func (e storeError) Error() string {
	return ErrStorageUnavailable.Error() + ": " + e.err.Error()
}

func (e storeError) Unwrap() []error {
	return []error{ErrStorageUnavailable, e.err}
}

func storageFailed(err error) error {
	if err == nil {
		return nil
	}
	return storeError{err: err}
}

func (h *Handler) store() (AttachmentStore, error) {
	if h.attachments == nil {
		return nil, StorageNotConfigured()
	}
	return h.attachments, nil
}

func (h *Handler) CreateAttachmentUpload(ctx context.Context, req *connect.Request[notesv1.CreateAttachmentUploadRequest]) (*connect.Response[notesv1.CreateAttachmentUploadResponse], error) {
	store, err := h.store()
	if err != nil {
		return nil, err
	}
	var out *notesv1.CreateAttachmentUploadResponse
	err = h.inWrite(ctx, func(tx pgx.Tx) error {
		resp, err := h.createAttachmentUpload(ctx, tx, store, req.Msg)
		out = resp
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "create attachment upload")
	}
	return connect.NewResponse(out), nil
}

func (h *Handler) createAttachmentUpload(ctx context.Context, tx pgx.Tx, store AttachmentStore,
	req *notesv1.CreateAttachmentUploadRequest) (*notesv1.CreateAttachmentUploadResponse, error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	user, err := requireUser(caller)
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
	seen, err := editableNote(ctx, tx, caller, req.GetNoteId())
	if err != nil {
		return nil, err
	}
	attachment, err := beginUpload(ctx, db.New(tx), caller.FamilyID, caller.Family(), seen.note.ID, user,
		fileName, contentType, size, clientUploadID)
	if err != nil {
		return nil, err
	}
	if attachment.UploadKey == nil {
		return nil, fmt.Errorf("attachment %d has no upload key", attachment.ID)
	}
	link, err := store.PresignPut(ctx, *attachment.UploadKey, attachments.UploadValid, int64(attachment.SizeBytes))
	if err != nil {
		return nil, storageFailed(err)
	}
	return &notesv1.CreateAttachmentUploadResponse{
		Attachment: convert.Attachment(attachment),
		UploadUrl:  link,
		ExpiresAt:  timestamppb.New(h.now().Add(attachments.UploadValid)),
	}, nil
}

func beginUpload(ctx context.Context, q *db.Queries, family pgtype.UUID, familyText string, noteID int64, user pgtype.UUID,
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
	store, err := h.store()
	if err != nil {
		return nil, err
	}
	var attachment db.NoteAttachment
	err = h.inRead(ctx, func(tx pgx.Tx) error {
		found, err := h.confirmable(ctx, tx, req.Msg.GetAttachmentId())
		attachment = found
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "confirm attachment upload")
	}
	if !attachment.ConfirmedAt.Valid {
		uploaded, err := uploadArrived(ctx, store, attachment)
		if err != nil {
			return nil, h.Fail(ctx, err, "confirm attachment upload")
		}
		if !uploaded {
			return nil, FailedPrecondition("nothing has been uploaded yet")
		}
		if err := verifyUpload(ctx, store, attachment); err != nil {
			return nil, h.Fail(ctx, err, "confirm attachment upload")
		}
	}
	var confirmed db.NoteAttachment
	err = h.inWrite(ctx, func(tx pgx.Tx) error {
		found, err := h.confirmable(ctx, tx, req.Msg.GetAttachmentId())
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

func (h *Handler) confirmable(ctx context.Context, tx pgx.Tx, rawID string) (db.NoteAttachment, error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return db.NoteAttachment{}, err
	}
	attachment, err := findAttachment(ctx, tx, caller, rawID)
	if err != nil {
		return db.NoteAttachment{}, err
	}
	user, err := requireUser(caller)
	if err != nil {
		return db.NoteAttachment{}, err
	}
	if attachment.UploadedByUserID != user {
		return db.NoteAttachment{}, attachmentMissing()
	}
	if _, err := editableNote(ctx, tx, caller, fmt.Sprint(*attachment.NoteID)); err != nil {
		return db.NoteAttachment{}, err
	}
	return attachment, nil
}

func attachmentMissing() error {
	return NotFound("that attachment does not exist")
}

func findAttachment(ctx context.Context, tx pgx.Tx, caller Caller, rawID string) (db.NoteAttachment, error) {
	id, err := parseID(rawID, "attachment_id")
	if err != nil {
		return db.NoteAttachment{}, err
	}
	rows, err := db.New(tx).AttachmentFind(ctx, db.AttachmentFindParams{ID: id, FamilyID: caller.FamilyID})
	if err != nil {
		return db.NoteAttachment{}, fmt.Errorf("find attachment: %w", err)
	}
	if len(rows) == 0 || rows[0].NoteID == nil {
		return db.NoteAttachment{}, attachmentMissing()
	}
	return rows[0], nil
}

func pendingUploadKey(attachment db.NoteAttachment) (string, error) {
	if attachment.UploadKey == nil {
		return "", fmt.Errorf("attachment %d has no upload key", attachment.ID)
	}
	return *attachment.UploadKey, nil
}

func uploadArrived(ctx context.Context, store AttachmentStore, attachment db.NoteAttachment) (bool, error) {
	if attachment.ConfirmedAt.Valid {
		return true, nil
	}
	uploadKey, err := pendingUploadKey(attachment)
	if err != nil {
		return false, err
	}
	_, found, err := store.Size(ctx, uploadKey)
	if err != nil {
		return false, storageFailed(err)
	}
	if found {
		return true, nil
	}
	return verifiedEarlier(ctx, store, attachment)
}

func verifiedEarlier(ctx context.Context, store AttachmentStore, attachment db.NoteAttachment) (bool, error) {
	size, found, err := store.Size(ctx, attachment.ObjectKey)
	if err != nil {
		return false, storageFailed(err)
	}
	if !found || size != int64(attachment.SizeBytes) {
		return false, nil
	}
	header, err := store.Head(ctx, attachment.ObjectKey, attachments.HeaderBytes)
	if err != nil {
		return false, storageFailed(err)
	}
	return attachments.LooksLike(attachment.ContentType, header), nil
}

func verifyUpload(ctx context.Context, store AttachmentStore, attachment db.NoteAttachment) error {
	if attachment.ConfirmedAt.Valid {
		return nil
	}
	uploadKey, err := pendingUploadKey(attachment)
	if err != nil {
		return err
	}
	_, found, err := store.Size(ctx, uploadKey)
	if err != nil {
		return storageFailed(err)
	}
	if !found {
		earlier, err := verifiedEarlier(ctx, store, attachment)
		if err != nil {
			return err
		}
		if earlier {
			return nil
		}
	}
	if err := store.Copy(ctx, uploadKey, attachment.ObjectKey); err != nil {
		return storageFailed(err)
	}
	stored, found, err := store.Size(ctx, attachment.ObjectKey)
	if err != nil {
		return storageFailed(err)
	}
	matches := found && stored == int64(attachment.SizeBytes)
	if matches {
		header, err := store.Head(ctx, attachment.ObjectKey, attachments.HeaderBytes)
		if err != nil {
			return storageFailed(err)
		}
		matches = attachments.LooksLike(attachment.ContentType, header)
	}
	if !matches {
		if err := store.Delete(ctx, attachment.ObjectKey); err != nil {
			return storageFailed(err)
		}
		if err := store.Delete(ctx, uploadKey); err != nil {
			return storageFailed(err)
		}
		return InvalidArgument("the uploaded file does not match the declared size and type")
	}
	if err := store.Delete(ctx, uploadKey); err != nil {
		return storageFailed(err)
	}
	return nil
}

func (h *Handler) ListAttachments(ctx context.Context, req *connect.Request[notesv1.ListAttachmentsRequest]) (*connect.Response[notesv1.ListAttachmentsResponse], error) {
	out := &notesv1.ListAttachmentsResponse{Attachments: []*notesv1.Attachment{}}
	err := h.inRead(ctx, func(tx pgx.Tx) error {
		caller, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		seen, err := visibleNote(ctx, tx, caller, req.Msg.GetNoteId())
		if err != nil {
			return err
		}
		noteID := seen.note.ID
		rows, err := db.New(tx).AttachmentsOnNote(ctx, &noteID)
		if err != nil {
			return fmt.Errorf("list attachments: %w", err)
		}
		shown := shownTo(seen)
		for _, row := range rows {
			if shown(row) {
				out.Attachments = append(out.Attachments, convert.Attachment(row))
			}
		}
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "list attachments")
	}
	return connect.NewResponse(out), nil
}

func (h *Handler) GetAttachmentUrl(ctx context.Context, req *connect.Request[notesv1.GetAttachmentUrlRequest]) (*connect.Response[notesv1.GetAttachmentUrlResponse], error) {
	store, err := h.store()
	if err != nil {
		return nil, err
	}
	var out *notesv1.GetAttachmentUrlResponse
	err = h.inRead(ctx, func(tx pgx.Tx) error {
		caller, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		attachment, err := findAttachment(ctx, tx, caller, req.Msg.GetAttachmentId())
		if err != nil {
			return err
		}
		if !attachment.ConfirmedAt.Valid {
			return attachmentMissing()
		}
		seen, visible, err := seeNote(ctx, tx, caller, *attachment.NoteID)
		if err != nil {
			return err
		}
		if !visible || !shownTo(seen)(attachment) {
			return attachmentMissing()
		}
		link, err := store.PresignGet(ctx, attachment.ObjectKey, attachments.LinkValid, attachment.ContentType,
			attachments.Disposition(attachment.ContentType, attachment.FileName))
		if err != nil {
			return storageFailed(err)
		}
		out = &notesv1.GetAttachmentUrlResponse{Url: link, ExpiresAt: timestamppb.New(h.now().Add(attachments.LinkValid))}
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "get attachment url")
	}
	return connect.NewResponse(out), nil
}

func shownTo(seen seenNote) func(db.NoteAttachment) bool {
	if seen.access.CanEdit {
		return func(db.NoteAttachment) bool { return true }
	}
	referenced := map[string]bool{}
	for _, block := range storedBlocks(seen.note) {
		referenced[block.GetImageUrl()] = true
	}
	return func(attachment db.NoteAttachment) bool {
		return !attachments.IsImageKey(attachment.ObjectKey) || referenced["attachment:"+strconv.FormatInt(attachment.ID, 10)]
	}
}
