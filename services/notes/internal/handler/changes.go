package handler

import (
	"context"
	"strconv"
	"strings"

	"connectrpc.com/connect"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/access"
	"github.com/nnc/family-manager/services/notes/internal/convert"
	"github.com/nnc/family-manager/services/notes/internal/journal"
)

const h2DefaultChanges = 100

func (h *Handler) ListNoteChanges(ctx context.Context, req *connect.Request[notesv1.ListNoteChangesRequest]) (*connect.Response[notesv1.ListNoteChangesResponse], error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.h2EnsureHome(ctx, caller, req.Msg.GetLocale()); err != nil {
		return nil, h.Fail(ctx, err, "ensure home notebook")
	}
	resp := &notesv1.ListNoteChangesResponse{}
	err = h.h2Tx(ctx, false, func(tx pgx.Tx) error {
		me, err := h2RequireUser(caller)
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

		limit := int32(h2DefaultChanges)
		if req.Msg.GetPageSize() > 0 {
			limit = min(req.Msg.GetPageSize(), h2MaxPageSize)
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
			if resp.Notes, err = h2NotesProto(ctx, tx, caller, notes); err != nil {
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
			if resp.Notebooks, err = h2NotebooksProto(ctx, tx, caller, groups); err != nil {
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

func (h *Handler) h2EnsureHome(ctx context.Context, caller Caller, requested string) error {
	if !caller.User.Valid {
		return nil
	}
	name := h2HomeName(h2HomeLocale(caller.Locale, requested))
	return h.h2Tx(ctx, true, func(tx pgx.Tx) error {
		q := db.New(tx)
		claimed, err := q.ChangeClaimHome(ctx, caller.FamilyID)
		if err != nil || claimed == 0 {
			return err
		}
		home, err := q.ChangeInsertHome(ctx, db.ChangeInsertHomeParams{
			Title: name, At: pgconv.TimestampFrom(h.Now()), FamilyID: caller.FamilyID, OwnerUserID: caller.User,
		})
		if err != nil {
			return err
		}
		_, err = q.ShareUpsertNotebookFamily(ctx, db.ShareUpsertNotebookFamilyParams{
			FamilyID: caller.FamilyID, TargetID: &home.ID, Permission: access.PermissionEdit, GrantedBy: caller.User,
		})
		return err
	})
}

func h2HomeLocale(claim, requested string) string {
	if fromRequest := h2KnownLocale(requested); fromRequest != "" {
		return fromRequest
	}
	if fromClaim := h2KnownLocale(claim); fromClaim != "" {
		return fromClaim
	}
	return "uk"
}

func h2HomeName(locale string) string {
	if h2KnownLocale(locale) == "en" {
		return "Home"
	}
	return "Дім"
}

func h2KnownLocale(tag string) string {
	stripped := strings.TrimFunc(tag, h2Whitespace)
	language, _, _ := strings.Cut(strings.Map(func(r rune) rune {
		if r == '_' {
			return '-'
		}
		return r
	}, stripped), "-")
	language = strings.ToLower(language)
	if language == "en" || language == "uk" {
		return language
	}
	return ""
}
