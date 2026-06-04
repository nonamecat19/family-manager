package handler

import (
	"context"
	"unicode/utf8"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/access"
	"github.com/nnc/family-manager/services/notes/internal/convert"
	"github.com/nnc/family-manager/services/notes/internal/journal"
	"github.com/nnc/family-manager/services/notes/internal/outbox"
)

const (
	maxCommentRunes      = 100_000
	defaultActivityLimit = 50
	maxActivityLimit     = 200
)

func (h *Handler) AddComment(ctx context.Context, req *connect.Request[notesv1.AddCommentRequest]) (*connect.Response[notesv1.AddCommentResponse], error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	var out *notesv1.Comment
	err = h.inWrite(ctx, func(tx pgx.Tx) error {
		seen, err := visibleNote(ctx, tx, caller, req.Msg.GetNoteId())
		if err != nil {
			return err
		}
		note := seen.note
		body := javaTrim(req.Msg.GetBody())
		if body == "" {
			return Refuse(ReasonCommentRequired, "body is required")
		}
		if utf8.RuneCountInString(body) > maxCommentRunes {
			return TooLong("body", maxCommentRunes, "a comment holds at most 100000 characters")
		}
		author, err := requireUser(caller)
		if err != nil {
			return err
		}
		q := db.New(tx)
		at := h.Now()
		comment, err := q.CommentInsert(ctx, db.CommentInsertParams{
			FamilyID: caller.FamilyID, NoteID: note.ID, AuthorUserID: author, Body: body,
			At: pgconv.TimestampFrom(at),
		})
		if err != nil {
			return err
		}
		if _, err := journal.Record(ctx, tx, caller.FamilyID, note.ID, author,
			notesv1.ActivityKind_ACTIVITY_KIND_COMMENTED, convert.Preview(body), h.Now()); err != nil {
			return err
		}
		if err := outbox.Commented(ctx, q, note, comment.ID, comment.AuthorUserID, h.Now()); err != nil {
			return err
		}
		comment.CreatedAt = pgconv.TimestampFrom(at)
		out = convert.Comment(comment)
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "add comment")
	}
	return connect.NewResponse(&notesv1.AddCommentResponse{Comment: out}), nil
}

func (h *Handler) ListComments(ctx context.Context, req *connect.Request[notesv1.ListCommentsRequest]) (*connect.Response[notesv1.ListCommentsResponse], error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	resp := &notesv1.ListCommentsResponse{}
	err = h.inRead(ctx, func(tx pgx.Tx) error {
		noteID, err := parseID(req.Msg.GetNoteId(), "note_id")
		if err != nil {
			return err
		}
		visible, err := canSee(ctx, tx, caller, noteID)
		if err != nil || !visible {
			return err
		}
		comments, err := db.New(tx).CommentsForNote(ctx, db.CommentsForNoteParams{
			FamilyID: caller.FamilyID, NoteID: noteID, IncludeResolved: req.Msg.GetIncludeResolved(),
		})
		if err != nil {
			return err
		}
		for _, comment := range comments {
			resp.Comments = append(resp.Comments, convert.Comment(comment))
		}
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "list comments")
	}
	return connect.NewResponse(resp), nil
}

func (h *Handler) ResolveComment(ctx context.Context, req *connect.Request[notesv1.ResolveCommentRequest]) (*connect.Response[notesv1.ResolveCommentResponse], error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	var out *notesv1.Comment
	err = h.inWrite(ctx, func(tx pgx.Tx) error {
		me, err := requireUser(caller)
		if err != nil {
			return err
		}
		commentID, err := parseID(req.Msg.GetCommentId(), "comment_id")
		if err != nil {
			return err
		}
		q := db.New(tx)
		comments, err := q.CommentByID(ctx, db.CommentByIDParams{ID: commentID, FamilyID: caller.FamilyID})
		if err != nil {
			return err
		}
		if len(comments) == 0 {
			return CommentNotFound()
		}
		comment := comments[0]
		notes, err := q.NoteLiveInFamily(ctx, db.NoteLiveInFamilyParams{ID: comment.NoteID, FamilyID: caller.FamilyID})
		if err != nil {
			return err
		}
		if len(notes) == 0 {
			return CommentNotFound()
		}
		note := notes[0]
		grant, _, err := noteAccess(ctx, tx, caller, note)
		if err != nil {
			return err
		}
		if !grant.Visible {
			return CommentNotFound()
		}
		if !access.SameUser(me, comment.AuthorUserID) && !access.SameUser(me, note.OwnerUserID) {
			return CommentNotFound()
		}
		if comment.Resolved != req.Msg.GetResolved() {
			comment, err = q.CommentResolve(ctx, db.CommentResolveParams{
				ID: comment.ID, Resolved: req.Msg.GetResolved(), At: pgconv.TimestampFrom(h.Now()),
			})
			if err != nil {
				return err
			}
		}
		out = convert.Comment(comment)
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "resolve comment")
	}
	return connect.NewResponse(&notesv1.ResolveCommentResponse{Comment: out}), nil
}

func (h *Handler) ListActivity(ctx context.Context, req *connect.Request[notesv1.ListActivityRequest]) (*connect.Response[notesv1.ListActivityResponse], error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	resp := &notesv1.ListActivityResponse{}
	err = h.inRead(ctx, func(tx pgx.Tx) error {
		noteID, err := parseID(req.Msg.GetNoteId(), "note_id")
		if err != nil {
			return err
		}
		limit := int32(defaultActivityLimit)
		if req.Msg.GetLimit() > 0 {
			limit = min(req.Msg.GetLimit(), maxActivityLimit)
		}
		seen, visible, err := noteGrant(ctx, tx, caller, noteID)
		if err != nil || !visible {
			return err
		}
		entries, err := journal.ForNote(ctx, tx, caller.FamilyID, noteID, limit)
		if err != nil {
			return err
		}
		for _, entry := range entries {
			resp.Activity = append(resp.Activity, convert.Activity(entry))
		}
		if !seen.access.CanEdit {
			hideRemovedTaskText(resp.Activity, storedBlocks(seen.note))
		}
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "list activity")
	}
	return connect.NewResponse(resp), nil
}
