package handler

import (
	"context"
	"strconv"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/convert"
	"github.com/nnc/family-manager/services/notes/internal/journal"
	"github.com/nnc/family-manager/services/notes/internal/merge"
)

func versionProto(v journal.Version, withBlocks bool) *notesv1.NoteVersion {
	return convert.NoteVersion(db.NoteVersion{
		ID: v.ID, NoteID: v.NoteID, AuthorUserID: v.AuthorUserID, EditorUserID: v.EditorUserID,
		Title: v.Title, Blocks: v.Blocks, CreatedAt: pgconv.TimestampFrom(v.CreatedAt),
	}, withBlocks)
}

func findVersion(ctx context.Context, tx pgx.Tx, note db.Note, rawID string) (journal.Version, error) {
	id, err := parseID(rawID, "version_id")
	if err != nil {
		return journal.Version{}, err
	}
	version, found, err := journal.FindVersion(ctx, tx, note.ID, id)
	if err != nil {
		return journal.Version{}, err
	}
	if !found {
		return journal.Version{}, NoteVersionNotFound()
	}
	return version, nil
}

func (h *Handler) ListNoteVersions(ctx context.Context, req *connect.Request[notesv1.ListNoteVersionsRequest]) (*connect.Response[notesv1.ListNoteVersionsResponse], error) {
	out := &notesv1.ListNoteVersionsResponse{}
	err := h.inRead(ctx, func(tx pgx.Tx) error {
		c, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		seen, err := editableNote(ctx, tx, c, req.Msg.GetNoteId())
		if err != nil {
			return err
		}
		size := pageSize(req.Msg.GetPageSize())
		before := int64(journal.NewestVersion)
		if req.Msg.GetPageToken() != "" {
			before, err = parseID(req.Msg.GetPageToken(), "page_token")
			if err != nil {
				return err
			}
		}
		fetched, err := journal.VersionsPage(ctx, tx, seen.note.ID, before, size+1)
		if err != nil {
			return err
		}
		page := fetched
		if len(fetched) > int(size) {
			page = fetched[:size]
		}
		for _, v := range page {
			out.Versions = append(out.Versions, versionProto(v, false))
		}
		if len(fetched) > int(size) {
			out.NextPageToken = strconv.FormatInt(page[len(page)-1].ID, 10)
		}
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "list note versions")
	}
	return connect.NewResponse(out), nil
}

func (h *Handler) GetNoteVersion(ctx context.Context, req *connect.Request[notesv1.GetNoteVersionRequest]) (*connect.Response[notesv1.GetNoteVersionResponse], error) {
	var out *notesv1.NoteVersion
	err := h.inRead(ctx, func(tx pgx.Tx) error {
		c, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		seen, err := editableNote(ctx, tx, c, req.Msg.GetNoteId())
		if err != nil {
			return err
		}
		version, err := findVersion(ctx, tx, seen.note, req.Msg.GetVersionId())
		if err != nil {
			return err
		}
		out = versionProto(version, true)
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "get note version")
	}
	return connect.NewResponse(&notesv1.GetNoteVersionResponse{Version: out}), nil
}

func (h *Handler) RestoreNoteVersion(ctx context.Context, req *connect.Request[notesv1.RestoreNoteVersionRequest]) (*connect.Response[notesv1.RestoreNoteVersionResponse], error) {
	var out *notesv1.Note
	err := h.inWrite(ctx, func(tx pgx.Tx) error {
		c, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		if err := lockNote(ctx, tx, c, req.Msg.GetNoteId()); err != nil {
			return err
		}
		seen, err := editableNote(ctx, tx, c, req.Msg.GetNoteId())
		if err != nil {
			return err
		}
		before := seen.note
		version, err := findVersion(ctx, tx, before, req.Msg.GetVersionId())
		if err != nil {
			return err
		}
		blocks := convert.DecodeBlocks(version.Blocks, "")
		if err := h.versions().BeforeReplace(ctx, tx, snapshot(before), c.User); err != nil {
			return err
		}
		after := before
		after.LastEditedByUserID = c.User
		document, err := loadDocument(ctx, tx, before)
		if err != nil {
			return err
		}
		if err := merge.Replace(document, version.Title, blocks, true, newBlockID); err != nil {
			return err
		}
		if err := saveDocument(ctx, tx, &after, document); err != nil {
			return err
		}
		if err := h.record(ctx, tx, c, before.ID, notesv1.ActivityKind_ACTIVITY_KIND_EDITED, ""); err != nil {
			return err
		}
		flushed, err := h.flushNote(ctx, tx, before, after)
		if err != nil {
			return err
		}
		out, err = presentNote(ctx, tx, c, flushed, seen.access)
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "restore note version")
	}
	return connect.NewResponse(&notesv1.RestoreNoteVersionResponse{Note: out}), nil
}
