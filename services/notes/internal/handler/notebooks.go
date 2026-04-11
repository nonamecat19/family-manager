package handler

import (
	"context"
	"strings"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/convert"
)

const notebookColor = "BLUE"

func homeLocale(claim, requested string) string {
	if fromRequest := knownLocale(requested); fromRequest != "" {
		return fromRequest
	}
	if fromClaim := knownLocale(claim); fromClaim != "" {
		return fromClaim
	}
	return "uk"
}

func homeName(locale string) string {
	if knownLocale(locale) == "en" {
		return "Home"
	}
	return "Дім"
}

func knownLocale(tag string) string {
	language := javaStrip(tag)
	if i := strings.IndexAny(language, "-_"); i >= 0 {
		language = language[:i]
	}
	language = strings.ToLower(language)
	if language == "en" || language == "uk" {
		return language
	}
	return ""
}

func (h *Handler) ensureHome(ctx context.Context, c Caller, requested string) error {
	if !c.User.Valid {
		return nil
	}
	name := homeName(homeLocale(c.Locale, requested))
	return h.inWrite(ctx, func(tx pgx.Tx) error {
		q := db.New(tx)
		claimed, err := q.HomeClaim(ctx, c.FamilyID)
		if err != nil || claimed == 0 {
			return err
		}
		home, err := q.NotebookInsert(ctx, db.NotebookInsertParams{
			Title: name, Color: notebookColor, At: h.at(), FamilyID: c.FamilyID, OwnerUserID: c.User, Home: true,
		})
		if err != nil {
			return err
		}
		return q.HomeShareWithFamily(ctx, db.HomeShareWithFamilyParams{
			FamilyID: c.FamilyID, NotebookID: &home.ID, GrantedByUserID: c.User,
		})
	})
}

func (h *Handler) ListNotebooks(ctx context.Context, req *connect.Request[notesv1.ListNotebooksRequest]) (*connect.Response[notesv1.ListNotebooksResponse], error) {
	c, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.ensureHome(ctx, c, req.Msg.GetLocale()); err != nil {
		return nil, h.Fail(ctx, err, "ensure home notebook")
	}
	out := &notesv1.ListNotebooksResponse{}
	err = h.inRead(ctx, func(tx pgx.Tx) error {
		rows, err := db.New(tx).NotebooksVisible(ctx, db.NotebooksVisibleParams{FamilyID: c.FamilyID, UserID: c.User})
		if err != nil {
			return err
		}
		for _, row := range rows {
			out.Notebooks = append(out.Notebooks, convert.Notebook(row.Group, row.NoteCount))
		}
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "list notebooks")
	}
	return connect.NewResponse(out), nil
}

func (h *Handler) CreateNotebook(ctx context.Context, req *connect.Request[notesv1.CreateNotebookRequest]) (*connect.Response[notesv1.CreateNotebookResponse], error) {
	var out *notesv1.Notebook
	err := h.inWrite(ctx, func(tx pgx.Tx) error {
		c, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		name := javaTrim(req.Msg.GetName())
		if name == "" {
			return Refuse(ReasonNameRequired, "name is required")
		}
		saved, err := db.New(tx).NotebookInsert(ctx, db.NotebookInsertParams{
			Title: name, Color: notebookColor, At: h.at(), FamilyID: c.FamilyID, OwnerUserID: c.User,
		})
		if err != nil {
			return err
		}
		out = convert.Notebook(saved, 0)
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "create notebook")
	}
	return connect.NewResponse(&notesv1.CreateNotebookResponse{Notebook: out}), nil
}

func (h *Handler) UpdateNotebook(ctx context.Context, req *connect.Request[notesv1.UpdateNotebookRequest]) (*connect.Response[notesv1.UpdateNotebookResponse], error) {
	var out *notesv1.Notebook
	err := h.inWrite(ctx, func(tx pgx.Tx) error {
		c, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		group, err := managedNotebook(ctx, tx, c, req.Msg.GetNotebookId())
		if err != nil {
			return err
		}
		name := javaTrim(req.Msg.GetName())
		if name == "" {
			return Refuse(ReasonNameRequired, "name is required")
		}
		if name != group.Title {
			rows, err := db.New(tx).NotebookUpdate(ctx, db.NotebookUpdateParams{
				Title: name, Color: group.Color, At: h.at(), OwnerUserID: group.OwnerUserID,
				ID: group.ID, Version: group.Version,
			})
			if err != nil {
				return err
			}
			if len(rows) == 0 {
				return errStaleRow
			}
			group = rows[0]
		}
		count, err := noteCount(ctx, tx, c, group.ID)
		if err != nil {
			return err
		}
		out = convert.Notebook(group, count)
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "update notebook")
	}
	return connect.NewResponse(&notesv1.UpdateNotebookResponse{Notebook: out}), nil
}

func (h *Handler) DeleteNotebook(ctx context.Context, req *connect.Request[notesv1.DeleteNotebookRequest]) (*connect.Response[notesv1.DeleteNotebookResponse], error) {
	err := h.inWrite(ctx, func(tx pgx.Tx) error {
		c, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		group, err := managedNotebook(ctx, tx, c, req.Msg.GetNotebookId())
		if err != nil {
			return err
		}
		q := db.New(tx)
		if err := q.NotebookClearNotes(ctx, db.NotebookClearNotesParams{NotebookID: &group.ID, FamilyID: c.FamilyID}); err != nil {
			return err
		}
		deleted, err := q.NotebookDelete(ctx, db.NotebookDeleteParams{ID: group.ID, Version: group.Version})
		if err != nil {
			return err
		}
		if deleted == 0 {
			return errStaleRow
		}
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "delete notebook")
	}
	return connect.NewResponse(&notesv1.DeleteNotebookResponse{}), nil
}
