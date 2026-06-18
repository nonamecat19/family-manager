package handler

import (
	"context"
	"fmt"
	"strconv"
	"time"
	"unicode/utf8"

	"connectrpc.com/connect"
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
	maxOperations      = 500
	maxOperationID     = 100
	maxTitleCodePoints = 255
)

func (h *Handler) ApplyNoteOps(ctx context.Context, req *connect.Request[notesv1.ApplyNoteOpsRequest]) (*connect.Response[notesv1.ApplyNoteOpsResponse], error) {
	var out *notesv1.ApplyNoteOpsResponse
	err := h.inWrite(ctx, func(tx pgx.Tx) error {
		resp, err := h.applyNoteOps(ctx, tx, req.Msg)
		out = resp
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "apply note ops")
	}
	return connect.NewResponse(out), nil
}

func (h *Handler) applyNoteOps(ctx context.Context, tx pgx.Tx, req *notesv1.ApplyNoteOpsRequest) (*notesv1.ApplyNoteOpsResponse, error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	user, err := requireUser(caller)
	if err != nil {
		return nil, err
	}
	ops, err := validatedOps(req.GetOps())
	if err != nil {
		return nil, err
	}
	if err := lockNote(ctx, tx, caller, req.GetNoteId()); err != nil {
		return nil, err
	}
	seen, err := editableNote(ctx, tx, caller, req.GetNoteId())
	if err != nil {
		return nil, err
	}
	note := seen.note
	q := db.New(tx)

	document, err := loadDocument(ctx, tx, note)
	if err != nil {
		return nil, err
	}
	before := document.Blocks()
	opIDs := make([]string, 0, len(ops))
	for _, op := range ops {
		opIDs = append(opIDs, op.GetOpId())
	}
	remembered, err := rememberedOps(ctx, q, note.ID, user, opIDs)
	if err != nil {
		return nil, err
	}
	m := merge.New(document, pgconv.UUIDString(user), newBlockID, remembered)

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

	changed := documentChanged(note, document)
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
		versions := h.versions()
		prior := snapshot(note)
		if copied {
			err = versions.BeforeReplace(ctx, tx, prior, user)
		} else {
			err = versions.BeforeEdit(ctx, tx, prior, user)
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
	note, err = saveMergedDocument(ctx, q, note, document, changed, editor, h.now())
	if err != nil {
		return nil, err
	}
	if err := rememberOps(ctx, q, note.ID, user, m.Fresh()); err != nil {
		return nil, err
	}
	present, err := presentNote(ctx, tx, caller, note, seen.access)
	if err != nil {
		return nil, err
	}
	resp.Note = present
	return resp, nil
}

func validatedOps(ops []*notesv1.NoteOp) ([]*notesv1.NoteOp, error) {
	if len(ops) > maxOperations {
		return nil, InvalidArgument("a batch holds at most " + strconv.Itoa(maxOperations) + " operations")
	}
	ids := make(map[string]bool, len(ops))
	accepted := make([]*notesv1.NoteOp, 0, len(ops))
	for _, op := range ops {
		if javaBlank(op.GetOpId()) || utf16Len(op.GetOpId()) > maxOperationID {
			return nil, InvalidArgument("op_id is required and at most " + strconv.Itoa(maxOperationID) + " characters")
		}
		if ids[op.GetOpId()] {
			return nil, InvalidArgument("op_id repeats within the batch")
		}
		ids[op.GetOpId()] = true
		switch body := op.GetOp().(type) {
		case *notesv1.NoteOp_SetTitle:
			title := javaTrim(body.SetTitle.GetTitle())
			if title == "" {
				return nil, Refuse(ReasonTitleRequired, "a title holds 1 to 255 characters")
			}
			if utf8.RuneCountInString(title) > maxTitleCodePoints {
				return nil, TooLong("title", maxTitleCodePoints, "a title holds 1 to 255 characters")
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

func saveMergedDocument(ctx context.Context, q *db.Queries, note db.Note, document *merge.Document, changed bool,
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

func rememberedOps(ctx context.Context, q *db.Queries, noteID int64, user pgtype.UUID, opIDs []string) (map[string]merge.Applied, error) {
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

func rememberOps(ctx context.Context, q *db.Queries, noteID int64, user pgtype.UUID, fresh map[string]merge.Applied) error {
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
