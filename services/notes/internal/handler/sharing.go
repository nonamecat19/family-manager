package handler

import (
	"context"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/access"
	"github.com/nnc/family-manager/services/notes/internal/convert"
	"github.com/nnc/family-manager/services/notes/internal/journal"
	"github.com/nnc/family-manager/services/notes/internal/outbox"
)

func (h *Handler) ShareNote(ctx context.Context, req *connect.Request[notesv1.ShareNoteRequest]) (*connect.Response[notesv1.ShareNoteResponse], error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	var out *notesv1.Share
	err = h.inWrite(ctx, func(tx pgx.Tx) error {
		me, err := requireUser(caller)
		if err != nil {
			return err
		}
		member, err := shareMember(req.Msg.GetSubject(), req.Msg.GetMemberUserId(), me)
		if err != nil {
			return err
		}
		permission := sharePermission(req.Msg.GetPermission())
		seen, err := visibleNote(ctx, tx, caller, req.Msg.GetNoteId())
		if err != nil {
			return err
		}
		note := seen.note
		if !access.SameUser(me, note.OwnerUserID) {
			return Refuse(ReasonOwnerRequired, "only the note's owner can share it")
		}
		share, err := upsertShare(ctx, tx, caller.FamilyID, note.ID, false, member, permission, me)
		if err != nil {
			return err
		}
		if _, err := journal.Record(ctx, tx, caller.FamilyID, note.ID, me, notesv1.ActivityKind_ACTIVITY_KIND_SHARED,
			memberDetail(member), h.Now()); err != nil {
			return err
		}
		if err := h.announce(ctx, tx, share); err != nil {
			return err
		}
		out = convert.Share(share)
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "share note")
	}
	return connect.NewResponse(&notesv1.ShareNoteResponse{Share: out}), nil
}

func (h *Handler) ShareNotebook(ctx context.Context, req *connect.Request[notesv1.ShareNotebookRequest]) (*connect.Response[notesv1.ShareNotebookResponse], error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	var out *notesv1.Share
	err = h.inWrite(ctx, func(tx pgx.Tx) error {
		me, err := requireUser(caller)
		if err != nil {
			return err
		}
		member, err := shareMember(req.Msg.GetSubject(), req.Msg.GetMemberUserId(), me)
		if err != nil {
			return err
		}
		permission := sharePermission(req.Msg.GetPermission())
		group, err := visibleNotebook(ctx, tx, caller, req.Msg.GetNotebookId())
		if err != nil {
			return err
		}
		if !access.SameUser(me, group.OwnerUserID) {
			return Refuse(ReasonOwnerRequired, "only the notebook's owner can share it")
		}
		share, err := upsertShare(ctx, tx, caller.FamilyID, group.ID, true, member, permission, me)
		if err != nil {
			return err
		}
		if err := h.announce(ctx, tx, share); err != nil {
			return err
		}
		ids, err := db.New(tx).ShareOwnLiveNotesInNotebook(ctx, db.ShareOwnLiveNotesInNotebookParams{
			FamilyID: caller.FamilyID, NotebookID: &group.ID, OwnerUserID: me,
		})
		if err != nil {
			return err
		}
		detail := memberDetail(member)
		for _, id := range ids {
			if _, err := journal.Record(ctx, tx, caller.FamilyID, id, me, notesv1.ActivityKind_ACTIVITY_KIND_SHARED,
				detail, h.Now()); err != nil {
				return err
			}
		}
		out = convert.Share(share)
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "share notebook")
	}
	return connect.NewResponse(&notesv1.ShareNotebookResponse{Share: out}), nil
}

func (h *Handler) Unshare(ctx context.Context, req *connect.Request[notesv1.UnshareRequest]) (*connect.Response[notesv1.UnshareResponse], error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	err = h.inWrite(ctx, func(tx pgx.Tx) error {
		shareID, err := parseID(req.Msg.GetShareId(), "share_id")
		if err != nil {
			return err
		}
		onNote, err := exactlyOneTarget(req.Msg.GetNoteId(), req.Msg.GetNotebookId())
		if err != nil {
			return err
		}
		q := db.New(tx)
		var target int64
		if onNote {
			noteID, err := parseID(req.Msg.GetNoteId(), "note_id")
			if err != nil {
				return err
			}
			rows, err := q.ShareAnyNote(ctx, db.ShareAnyNoteParams{ID: noteID, FamilyID: caller.FamilyID})
			if err != nil {
				return err
			}
			if len(rows) == 0 || !access.SameUser(caller.User, rows[0].OwnerUserID) {
				return ShareNotFound()
			}
			target = rows[0].ID
		} else {
			notebookID, err := parseID(req.Msg.GetNotebookId(), "notebook_id")
			if err != nil {
				return err
			}
			rows, err := q.ShareNotebookByID(ctx, db.ShareNotebookByIDParams{ID: notebookID, FamilyID: caller.FamilyID})
			if err != nil {
				return err
			}
			if len(rows) == 0 || !access.SameUser(caller.User, rows[0].OwnerUserID) {
				return ShareNotFound()
			}
			target = rows[0].ID
		}
		shares, err := q.ShareByID(ctx, db.ShareByIDParams{ID: shareID, FamilyID: caller.FamilyID})
		if err != nil {
			return err
		}
		if len(shares) == 0 {
			return ShareNotFound()
		}
		share := shares[0]
		matches := share.NotebookID != nil && *share.NotebookID == target
		if onNote {
			matches = share.NoteID != nil && *share.NoteID == target
		}
		if !matches {
			return ShareNotFound()
		}
		_, err = q.ShareDelete(ctx, share.ID)
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "unshare")
	}
	return connect.NewResponse(&notesv1.UnshareResponse{}), nil
}

func (h *Handler) ListShares(ctx context.Context, req *connect.Request[notesv1.ListSharesRequest]) (*connect.Response[notesv1.ListSharesResponse], error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	resp := &notesv1.ListSharesResponse{}
	err = h.inRead(ctx, func(tx pgx.Tx) error {
		onNote, err := exactlyOneTarget(req.Msg.GetNoteId(), req.Msg.GetNotebookId())
		if err != nil {
			return err
		}
		q := db.New(tx)
		var shares []db.Share
		if onNote {
			seen, err := visibleNote(ctx, tx, caller, req.Msg.GetNoteId())
			if err != nil {
				return err
			}
			shares, err = q.SharesOnNotes(ctx, db.SharesOnNotesParams{FamilyID: caller.FamilyID, NoteIds: []int64{seen.note.ID}})
			if err != nil {
				return err
			}
		} else {
			group, err := visibleNotebook(ctx, tx, caller, req.Msg.GetNotebookId())
			if err != nil {
				return err
			}
			shares, err = q.SharesOnNotebooks(ctx, db.SharesOnNotebooksParams{FamilyID: caller.FamilyID, NotebookIds: []int64{group.ID}})
			if err != nil {
				return err
			}
		}
		for _, share := range shares {
			resp.Shares = append(resp.Shares, convert.Share(share))
		}
		return nil
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "list shares")
	}
	return connect.NewResponse(resp), nil
}

func (h *Handler) ListSharedWithMe(ctx context.Context, req *connect.Request[notesv1.ListSharedWithMeRequest]) (*connect.Response[notesv1.ListSharedWithMeResponse], error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	resp := &notesv1.ListSharedWithMeResponse{}
	err = h.inRead(ctx, func(tx pgx.Tx) error {
		q := db.New(tx)
		notes, err := q.ShareNotesSharedWithMe(ctx, db.ShareNotesSharedWithMeParams{
			FamilyID: caller.FamilyID, UserID: caller.User, RowLimit: pageSize(req.Msg.GetPageSize()),
		})
		if err != nil {
			return err
		}
		resp.Notes, err = notesProto(ctx, tx, caller, notes)
		if err != nil {
			return err
		}
		groups, err := q.ShareNotebooksSharedWithMe(ctx, db.ShareNotebooksSharedWithMeParams{
			FamilyID: caller.FamilyID, UserID: caller.User,
		})
		if err != nil {
			return err
		}
		resp.Notebooks, err = notebooksProto(ctx, tx, caller, groups)
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "list shared with me")
	}
	return connect.NewResponse(resp), nil
}

func (h *Handler) announce(ctx context.Context, tx pgx.Tx, share db.Share) error {
	if share.Version != 0 {
		return nil
	}
	return outbox.Shared(ctx, db.New(tx), share, h.Now())
}

func upsertShare(ctx context.Context, tx pgx.Tx, family pgtype.UUID, target int64, notebook bool, member pgtype.UUID,
	permission int16, grantedBy pgtype.UUID) (db.Share, error) {
	if member.Valid {
		removed, err := access.RecordedRemoved(ctx, tx, family, member)
		if err != nil {
			return db.Share{}, err
		}
		if removed {
			return db.Share{}, Refuse(ReasonMemberNotInFamily, "this person is not in your family")
		}
	}
	q := db.New(tx)
	switch {
	case notebook && member.Valid:
		return q.ShareUpsertNotebookMember(ctx, db.ShareUpsertNotebookMemberParams{
			FamilyID: family, TargetID: &target, MemberUserID: member, Permission: permission, GrantedBy: grantedBy,
		})
	case notebook:
		return q.ShareUpsertNotebookFamily(ctx, db.ShareUpsertNotebookFamilyParams{
			FamilyID: family, TargetID: &target, Permission: permission, GrantedBy: grantedBy,
		})
	case member.Valid:
		return q.ShareUpsertNoteMember(ctx, db.ShareUpsertNoteMemberParams{
			FamilyID: family, TargetID: &target, MemberUserID: member, Permission: permission, GrantedBy: grantedBy,
		})
	default:
		return q.ShareUpsertNoteFamily(ctx, db.ShareUpsertNoteFamilyParams{
			FamilyID: family, TargetID: &target, Permission: permission, GrantedBy: grantedBy,
		})
	}
}

func shareMember(subject notesv1.ShareSubject, memberUserID string, me pgtype.UUID) (pgtype.UUID, error) {
	switch subject {
	case notesv1.ShareSubject_SHARE_SUBJECT_MEMBER:
		parsed, err := javaUUID(javaTrim(memberUserID))
		if err != nil {
			return pgtype.UUID{}, InvalidArgument("member_user_id is required when subject is MEMBER")
		}
		member := pgtype.UUID{Bytes: parsed, Valid: true}
		if access.SameUser(member, me) {
			return pgtype.UUID{}, Refuse(ReasonAlreadyOwner, "you already own this")
		}
		return member, nil
	case notesv1.ShareSubject_SHARE_SUBJECT_FAMILY:
		if !javaBlank(memberUserID) {
			return pgtype.UUID{}, InvalidArgument("member_user_id must be empty when subject is FAMILY")
		}
		return pgtype.UUID{}, nil
	}
	return pgtype.UUID{}, InvalidArgument("subject must be MEMBER or FAMILY")
}

func sharePermission(permission notesv1.SharePermission) int16 {
	if permission == notesv1.SharePermission_SHARE_PERMISSION_EDIT {
		return access.PermissionEdit
	}
	return access.PermissionView
}

func memberDetail(member pgtype.UUID) string {
	if !member.Valid {
		return ""
	}
	return pgconv.UUIDString(member)
}

func exactlyOneTarget(noteID, notebookID string) (bool, error) {
	note := !javaBlank(noteID)
	notebook := !javaBlank(notebookID)
	if note == notebook {
		return false, InvalidArgument("exactly one of note_id and notebook_id is required")
	}
	return note, nil
}
