package handler

import (
	"context"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/access"
)

func (h *Handler) DeleteNote(ctx context.Context, req *connect.Request[notesv1.DeleteNoteRequest]) (*connect.Response[notesv1.DeleteNoteResponse], error) {
	err := h.inWrite(ctx, func(tx pgx.Tx) error {
		c, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		if err := lockNote(ctx, tx, c, req.Msg.GetNoteId()); err != nil {
			return err
		}
		seen, err := managedNote(ctx, tx, c, req.Msg.GetNoteId())
		if err != nil {
			return err
		}
		after := seen.note
		after.DeletedAt = h.at()
		_, err = h.flushNote(ctx, tx, seen.note, after)
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "delete note")
	}
	return connect.NewResponse(&notesv1.DeleteNoteResponse{}), nil
}

func (h *Handler) RestoreNote(ctx context.Context, req *connect.Request[notesv1.RestoreNoteRequest]) (*connect.Response[notesv1.RestoreNoteResponse], error) {
	var out *notesv1.Note
	err := h.inWrite(ctx, func(tx pgx.Tx) error {
		c, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		note, err := ownedNote(ctx, tx, c, req.Msg.GetNoteId())
		if err != nil {
			return err
		}
		if note.DeletedAt.Valid {
			if !note.DeletedAt.Time.After(h.now().Add(-trashRetention)) {
				return NoteNotFound()
			}
			after := note
			after.DeletedAt = pgtype.Timestamptz{}
			note, err = h.flushNote(ctx, tx, note, after)
			if err != nil {
				return err
			}
		}
		grant, _, err := noteAccess(ctx, tx, c, note)
		if err != nil {
			return err
		}
		out, err = presentNote(ctx, tx, c, note, grant)
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "restore note")
	}
	return connect.NewResponse(&notesv1.RestoreNoteResponse{Note: out}), nil
}

func (h *Handler) PurgeNote(ctx context.Context, req *connect.Request[notesv1.PurgeNoteRequest]) (*connect.Response[notesv1.PurgeNoteResponse], error) {
	err := h.inWrite(ctx, func(tx pgx.Tx) error {
		c, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		note, err := ownedNote(ctx, tx, c, req.Msg.GetNoteId())
		if err != nil {
			return err
		}
		if !note.DeletedAt.Valid {
			return Refuse(ReasonNoteNotTrashed, "move the note to the trash before deleting it for good")
		}
		q := db.New(tx)
		if err := q.TrashDetachChildren(ctx, &note.ID); err != nil {
			return err
		}
		return q.TrashPurge(ctx, note.ID)
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "purge note")
	}
	return connect.NewResponse(&notesv1.PurgeNoteResponse{}), nil
}

func ownedNote(ctx context.Context, tx pgx.Tx, c Caller, rawID string) (db.Note, error) {
	if err := lockNote(ctx, tx, c, rawID); err != nil {
		return db.Note{}, err
	}
	id, err := parseID(rawID, "note_id")
	if err != nil {
		return db.Note{}, err
	}
	rows, err := db.New(tx).NoteInFamily(ctx, db.NoteInFamilyParams{ID: id, FamilyID: c.FamilyID})
	if err != nil {
		return db.Note{}, err
	}
	if len(rows) == 0 {
		return db.Note{}, NoteNotFound()
	}
	note := rows[0]
	if note.OwnerUserID.Valid && !access.SameUser(note.OwnerUserID, c.User) {
		return db.Note{}, NoteNotFound()
	}
	return note, nil
}
