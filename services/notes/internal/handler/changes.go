package handler

import (
	"context"
	"strconv"

	"connectrpc.com/connect"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/access"
	"github.com/nnc/family-manager/services/notes/internal/convert"
	"github.com/nnc/family-manager/services/notes/internal/journal"
)

const defaultChanges = 100

func (h *Handler) ListNoteChanges(ctx context.Context, req *connect.Request[notesv1.ListNoteChangesRequest]) (*connect.Response[notesv1.ListNoteChangesResponse], error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.ensureHome(ctx, caller, req.Msg.GetLocale()); err != nil {
		return nil, h.Fail(ctx, err, "ensure home notebook")
	}
	resp := &notesv1.ListNoteChangesResponse{}
	err = h.inRead(ctx, func(tx pgx.Tx) error {
		me, err := requireUser(caller)
		if err != nil {
			return err
		}
		now := h.Now()
		family, user := uuid.UUID(caller.FamilyID.Bytes), uuid.UUID(me.Bytes)
		var cursor convert.ChangeCursor
		if req.Msg.GetCursor() == "" {
			latest, err := journal.Latest(ctx, tx, caller.FamilyID)
			if err != nil {
				return err
			}
			cursor = convert.StartChangeCursor(family, user, latest, now)
		} else {
			cursor, err = convert.DecodeChangeCursor(req.Msg.GetCursor())
			if err != nil {
				return InvalidArgument("cursor is not valid")
			}
			stale := cursor.FamilyID != family || cursor.UserID != user ||
				cursor.CaughtUpAt.Before(now.Add(-journal.RemovalsRemembered))
			if !stale {
				latest, err := journal.Latest(ctx, tx, caller.FamilyID)
				if err != nil {
					return err
				}
				stale = cursor.After > latest
			}
			if stale {
				return FailedPrecondition("this cursor can no longer be used, sync from the start")
			}
		}

		limit := int32(defaultChanges)
		if req.Msg.GetPageSize() > 0 {
			limit = min(req.Msg.GetPageSize(), maxPageSize)
		}
		fetched, err := journal.Since(ctx, tx, caller.FamilyID, me, cursor.After, cursor.CaughtUp, limit+1)
		if err != nil {
			return err
		}
		more := len(fetched) > int(limit)
		page := fetched
		if more {
			page = fetched[:limit]
		}

		var noteIDs, notebookIDs []int64
		for _, change := range page {
			if change.Note {
				noteIDs = append(noteIDs, change.ID)
			} else {
				notebookIDs = append(notebookIDs, change.ID)
			}
		}
		q := db.New(tx)
		seenNotes := map[int64]bool{}
		if len(noteIDs) > 0 {
			visible, err := access.VisibleNoteIDs(ctx, tx, caller.FamilyID, me, noteIDs)
			if err != nil {
				return err
			}
			notes, err := q.ShareNotesByIDs(ctx, visible)
			if err != nil {
				return err
			}
			if resp.Notes, err = notesProto(ctx, tx, caller, notes); err != nil {
				return err
			}
			for _, note := range notes {
				seenNotes[note.ID] = true
			}
		}
		seenNotebooks := map[int64]bool{}
		if len(notebookIDs) > 0 {
			visible, err := access.VisibleNotebookIDs(ctx, tx, caller.FamilyID, me, notebookIDs)
			if err != nil {
				return err
			}
			groups, err := q.ShareNotebooksByIDs(ctx, visible)
			if err != nil {
				return err
			}
			if resp.Notebooks, err = notebooksProto(ctx, tx, caller, groups); err != nil {
				return err
			}
			for _, group := range groups {
				seenNotebooks[group.ID] = true
			}
		}
		for _, id := range noteIDs {
			if !seenNotes[id] {
				resp.RemovedNoteIds = append(resp.RemovedNoteIds, strconv.FormatInt(id, 10))
			}
		}
		for _, id := range notebookIDs {
			if !seenNotebooks[id] {
				resp.RemovedNotebookIds = append(resp.RemovedNotebookIds, strconv.FormatInt(id, 10))
			}
		}

		after := cursor.After
		if len(page) > 0 {
			after = page[len(page)-1].Position
		}
		next := convert.ChangeCursor{FamilyID: family, UserID: user, After: after, CaughtUp: cursor.CaughtUp, CaughtUpAt: cursor.CaughtUpAt}
		if !more {
			seen := max(after, cursor.CaughtUp)
			next = convert.ChangeCursor{FamilyID: family, UserID: user, After: seen, CaughtUp: seen, CaughtUpAt: now}
		}
		resp.HasMore = more
		resp.NextCursor = next.Encode()
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "list note changes")
	}
	return connect.NewResponse(resp), nil
}
