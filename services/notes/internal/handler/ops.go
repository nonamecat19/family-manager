package handler

import (
	"context"
	"fmt"
	"strconv"
	"time"
	"unicode/utf8"

	"connectrpc.com/connect"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/convert"
	"github.com/nnc/family-manager/services/notes/internal/journal"
	"github.com/nnc/family-manager/services/notes/internal/merge"
)

const (
	h3MaxOperations      = 500
	h3MaxOperationID     = 100
	h3MaxTitleCodePoints = 255
)

func h3NewBlockID() string {
	return "s-" + uuid.NewString()
}

func (h *Handler) ApplyNoteOps(ctx context.Context, req *connect.Request[notesv1.ApplyNoteOpsRequest]) (*connect.Response[notesv1.ApplyNoteOpsResponse], error) {
	var out *notesv1.ApplyNoteOpsResponse
	err := h.h3InTx(ctx, false, func(tx pgx.Tx) error {
		resp, err := h.h3ApplyNoteOps(ctx, tx, req.Msg)
		out = resp
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "apply note ops")
	}
	return connect.NewResponse(out), nil
}

func (h *Handler) h3ApplyNoteOps(ctx context.Context, tx pgx.Tx, req *notesv1.ApplyNoteOpsRequest) (*notesv1.ApplyNoteOpsResponse, error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	user, err := h3RequireUser(caller)
	if err != nil {
		return nil, err
	}
	ops, err := h3ValidatedOps(req.GetOps())
	if err != nil {
		return nil, err
	}
	if err := h3LockNote(ctx, tx, caller.FamilyID, req.GetNoteId()); err != nil {
		return nil, err
	}
	seen, err := h3EditableNote(ctx, tx, caller, req.GetNoteId())
	if err != nil {
		return nil, err
	}
	note := seen.note
	q := db.New(tx)

	document, err := h3LoadDocument(ctx, q, note)
	if err != nil {
		return nil, err
	}
	before := document.Blocks()
	opIDs := make([]string, 0, len(ops))
	for _, op := range ops {
		opIDs = append(opIDs, op.GetOpId())
	}
	remembered, err := h3Remembered(ctx, q, note.ID, user, opIDs)
	if err != nil {
		return nil, err
	}
	m := merge.New(document, pgconv.UUIDString(user), h3NewBlockID, remembered)

	resp := &notesv1.ApplyNoteOpsResponse{Conflicts: []*notesv1.NoteConflict{}}
	for _, op := range ops {
		applied, err := m.Apply(op)
		if err != nil {
			return nil, fmt.Errorf("apply op %q: %w", op.GetOpId(), err)
		}
		if applied.Conflicted() {
			resp.Conflicts = append(resp.Conflicts, &notesv1.NoteConflict{
				OpId:       op.GetOpId(),
				Kind:       applied.Kind,
				BlockId:    applied.BlockID,
				NewBlockId: applied.NewBlockID,
			})
		}
	}

	changed := h3DocumentChanged(note, document)
	editor := note.LastEditedByUserID
	if changed {
		copied := false
		for _, applied := range m.Fresh() {
			if applied.Kind == notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_BLOCK_COPIED ||
				applied.Kind == notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_TITLE_COPIED {
				copied = true
				break
			}
		}
		versions := journal.Versions{Canonical: h3Canonical, Now: h.now}
		snapshot := h3Snapshot(note)
		if copied {
			err = versions.BeforeReplace(ctx, tx, snapshot, user)
		} else {
			err = versions.BeforeEdit(ctx, tx, snapshot, user)
		}
		if err != nil {
			return nil, err
		}
		edit := journal.ClassifyEdit(note.Title, before, document.Title(), document.Blocks(), convert.Preview)
		editor = user
		if _, err := journal.Record(ctx, tx, caller.FamilyID, note.ID, user, edit.Kind, edit.Detail, h.now()); err != nil {
			return nil, err
		}
	}
	note, err = h3SaveDocument(ctx, q, note, document, changed, editor, h.now())
	if err != nil {
		return nil, err
	}
	if err := h3Remember(ctx, q, note.ID, user, m.Fresh()); err != nil {
		return nil, err
	}
	present, err := h3Present(ctx, tx, caller, note, seen.access)
	if err != nil {
		return nil, err
	}
	resp.Note = present
	return resp, nil
}

func h3ValidatedOps(ops []*notesv1.NoteOp) ([]*notesv1.NoteOp, error) {
	if len(ops) > h3MaxOperations {
		return nil, InvalidArgument("a batch holds at most " + strconv.Itoa(h3MaxOperations) + " operations")
	}
	ids := make(map[string]bool, len(ops))
	accepted := make([]*notesv1.NoteOp, 0, len(ops))
	for _, op := range ops {
		if h3JavaBlank(op.GetOpId()) || h3UTF16Length(op.GetOpId()) > h3MaxOperationID {
			return nil, InvalidArgument("op_id is required and at most " + strconv.Itoa(h3MaxOperationID) + " characters")
		}
		if ids[op.GetOpId()] {
			return nil, InvalidArgument("op_id repeats within the batch")
		}
		ids[op.GetOpId()] = true
		switch body := op.GetOp().(type) {
		case *notesv1.NoteOp_SetTitle:
			title := h3JavaTrim(body.SetTitle.GetTitle())
			if title == "" {
				return nil, Refuse(ReasonTitleRequired, "a title holds 1 to 255 characters")
			}
			if utf8.RuneCountInString(title) > h3MaxTitleCodePoints {
				return nil, TooLong("title", h3MaxTitleCodePoints, "a title holds 1 to 255 characters")
			}
			trimmed := proto.CloneOf(op)
			trimmed.GetSetTitle().Title = title
			accepted = append(accepted, trimmed)
			continue
		case *notesv1.NoteOp_InsertBlock:
			if body.InsertBlock.GetBlock() == nil {
				return nil, InvalidArgument("block is required")
			}
		case *notesv1.NoteOp_UpdateBlock:
			if body.UpdateBlock.GetBlock().GetId() == "" {
				return nil, InvalidArgument("block.id is required")
			}
		case *notesv1.NoteOp_SetChecked:
			if body.SetChecked.GetBlockId() == "" {
				return nil, InvalidArgument("block_id is required")
			}
		case *notesv1.NoteOp_MoveBlock:
			if body.MoveBlock.GetBlockId() == "" {
				return nil, InvalidArgument("block_id is required")
			}
		case *notesv1.NoteOp_DeleteBlock:
			if body.DeleteBlock.GetBlockId() == "" {
				return nil, InvalidArgument("block_id is required")
			}
		default:
			return nil, InvalidArgument("an operation is required")
		}
		accepted = append(accepted, op)
	}
	return accepted, nil
}

func h3Text(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func h3StoredBlocks(note db.Note) []*notesv1.Block {
	return convert.DecodeBlocks(h3Text(note.Blocks), h3Text(note.Content))
}

func h3Canonical(blocks, content *string) (string, error) {
	return convert.EncodeBlocks(convert.DecodeBlocks(h3Text(blocks), h3Text(content)))
}

func h3Snapshot(note db.Note) journal.NoteSnapshot {
	return journal.NoteSnapshot{
		ID:           note.ID,
		FamilyID:     note.FamilyID,
		Title:        note.Title,
		Blocks:       note.Blocks,
		Content:      note.Content,
		Owner:        note.OwnerUserID,
		LastEditedBy: note.LastEditedByUserID,
	}
}

func h3LoadDocument(ctx context.Context, q *db.Queries, note db.Note) (*merge.Document, error) {
	rows, err := q.H3Tombstones(ctx, note.ID)
	if err != nil {
		return nil, fmt.Errorf("load tombstones: %w", err)
	}
	tombstones := make(map[string]string, len(rows))
	for _, row := range rows {
		tombstones[row.BlockID] = row.AfterBlockID
	}
	return merge.NewDocument(note.Title, note.TitleRevision, note.RevisionSeq, h3StoredBlocks(note), tombstones), nil
}

func h3DocumentChanged(note db.Note, document *merge.Document) bool {
	if note.Title != document.Title() {
		return true
	}
	stored := h3StoredBlocks(note)
	current := document.Blocks()
	if len(stored) != len(current) {
		return true
	}
	for i := range stored {
		if !proto.Equal(stored[i], current[i]) {
			return true
		}
	}
	return false
}

func h3SaveDocument(ctx context.Context, q *db.Queries, note db.Note, document *merge.Document, changed bool,
	editor pgtype.UUID, now time.Time) (db.Note, error) {
	if !changed && note.RevisionSeq == document.Sequence() {
		return note, nil
	}
	if err := q.H3ClearTombstones(ctx, note.ID); err != nil {
		return db.Note{}, fmt.Errorf("clear tombstones: %w", err)
	}
	tombstones := document.Tombstones()
	if len(tombstones) > 0 {
		params := db.H3InsertTombstonesParams{NoteID: note.ID}
		for blockID, after := range tombstones {
			params.BlockIds = append(params.BlockIds, blockID)
			params.AfterBlockIds = append(params.AfterBlockIds, after)
		}
		if err := q.H3InsertTombstones(ctx, params); err != nil {
			return db.Note{}, fmt.Errorf("save tombstones: %w", err)
		}
	}
	blocks := document.Blocks()
	encoded, err := convert.EncodeBlocks(blocks)
	if err != nil {
		return db.Note{}, fmt.Errorf("encode blocks: %w", err)
	}
	content := convert.ToPlainText(blocks)
	dirty := note.Title != document.Title() ||
		note.Blocks == nil || *note.Blocks != encoded ||
		note.Content == nil || *note.Content != content ||
		note.TitleRevision != document.TitleRevision() ||
		note.RevisionSeq != document.Sequence() ||
		note.LastEditedByUserID != editor
	if !dirty {
		return note, nil
	}
	saved, err := q.H3WriteDocument(ctx, db.H3WriteDocumentParams{
		ID:                 note.ID,
		Title:              document.Title(),
		Blocks:             &encoded,
		Content:            &content,
		TitleRevision:      document.TitleRevision(),
		RevisionSeq:        document.Sequence(),
		LastEditedByUserID: editor,
		UpdatedAt:          pgconv.TimestampFrom(now),
	})
	if err != nil {
		return db.Note{}, fmt.Errorf("save note: %w", err)
	}
	return saved, nil
}

func h3Remembered(ctx context.Context, q *db.Queries, noteID int64, user pgtype.UUID, opIDs []string) (map[string]merge.Applied, error) {
	out := map[string]merge.Applied{}
	if len(opIDs) == 0 {
		return out, nil
	}
	rows, err := q.OpRemembered(ctx, db.OpRememberedParams{NoteID: noteID, UserID: user, OpIds: opIDs})
	if err != nil {
		return nil, fmt.Errorf("load remembered ops: %w", err)
	}
	for _, row := range rows {
		applied := merge.Applied{
			BlockID:    row.BlockID,
			Kind:       notesv1.NoteConflictKind(row.ConflictKind),
			NewBlockID: row.NewBlockID,
		}
		if row.BaseBefore != nil {
			base := *row.BaseBefore
			applied.BaseBefore = &base
		}
		if row.RevisionAfter != nil {
			revision := *row.RevisionAfter
			applied.RevisionAfter = &revision
		}
		out[row.OpID] = applied
	}
	return out, nil
}

func h3Remember(ctx context.Context, q *db.Queries, noteID int64, user pgtype.UUID, fresh map[string]merge.Applied) error {
	for opID, applied := range fresh {
		params := db.OpRememberParams{
			NoteID:       noteID,
			UserID:       user,
			OpID:         opID,
			BlockID:      applied.BlockID,
			ConflictKind: int16(applied.Kind),
			NewBlockID:   applied.NewBlockID,
		}
		if applied.BaseBefore != nil {
			base := *applied.BaseBefore
			params.BaseBefore = &base
		}
		if applied.RevisionAfter != nil {
			revision := *applied.RevisionAfter
			params.RevisionAfter = &revision
		}
		if err := q.OpRemember(ctx, params); err != nil {
			return fmt.Errorf("remember op %q: %w", opID, err)
		}
	}
	return nil
}
