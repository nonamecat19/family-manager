package handler

import (
	"context"
	"errors"
	"math"
	"strings"
	"unicode"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/access"
	"github.com/nnc/family-manager/services/notes/internal/convert"
	"github.com/nnc/family-manager/services/notes/internal/journal"
	"github.com/nnc/family-manager/services/notes/internal/members"
	"github.com/nnc/family-manager/services/notes/internal/outbox"
)

const (
	h2DefaultPageSize = 50
	h2MaxPageSize     = 200
)

var errH2NoPool = errors.New("notes: the handler has no database pool")

func (h *Handler) ShareNote(ctx context.Context, req *connect.Request[notesv1.ShareNoteRequest]) (*connect.Response[notesv1.ShareNoteResponse], error) {
	caller, err := h.Caller(ctx)
	if err != nil {
		return nil, err
	}
	var out *notesv1.Share
	err = h.h2Tx(ctx, true, func(tx pgx.Tx) error {
		me, err := h2RequireUser(caller)
		if err != nil {
			return err
		}
		member, err := h2ShareMember(req.Msg.GetSubject(), req.Msg.GetMemberUserId(), me)
		if err != nil {
			return err
		}
		permission := h2Permission(req.Msg.GetPermission())
		note, _, err := h2VisibleNote(ctx, tx, caller, req.Msg.GetNoteId())
		if err != nil {
			return err
		}
		if !access.SameUser(me, note.OwnerUserID) {
			return Refuse(ReasonOwnerRequired, "only the note's owner can share it")
		}
		share, err := h2Upsert(ctx, tx, caller.FamilyID, note.ID, false, member, permission, me)
		if err != nil {
			return err
		}
		if _, err := journal.Record(ctx, tx, caller.FamilyID, note.ID, me, notesv1.ActivityKind_ACTIVITY_KIND_SHARED,
			h2MemberDetail(member), h.Now()); err != nil {
			return err
		}
		if err := h.h2Announce(ctx, tx, share); err != nil {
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
	err = h.h2Tx(ctx, true, func(tx pgx.Tx) error {
		me, err := h2RequireUser(caller)
		if err != nil {
			return err
		}
		member, err := h2ShareMember(req.Msg.GetSubject(), req.Msg.GetMemberUserId(), me)
		if err != nil {
			return err
		}
		permission := h2Permission(req.Msg.GetPermission())
		group, err := h2VisibleNotebook(ctx, tx, caller, req.Msg.GetNotebookId())
		if err != nil {
			return err
		}
		if !access.SameUser(me, group.OwnerUserID) {
			return Refuse(ReasonOwnerRequired, "only the notebook's owner can share it")
		}
		share, err := h2Upsert(ctx, tx, caller.FamilyID, group.ID, true, member, permission, me)
		if err != nil {
			return err
		}
		if err := h.h2Announce(ctx, tx, share); err != nil {
			return err
		}
		ids, err := db.New(tx).ShareOwnLiveNotesInNotebook(ctx, db.ShareOwnLiveNotesInNotebookParams{
			FamilyID: caller.FamilyID, NotebookID: &group.ID, OwnerUserID: me,
		})
		if err != nil {
			return err
		}
		detail := h2MemberDetail(member)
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
	err = h.h2Tx(ctx, true, func(tx pgx.Tx) error {
		shareID, err := h2ParseID(req.Msg.GetShareId(), "share_id")
		if err != nil {
			return err
		}
		onNote, err := h2ExactlyOneTarget(req.Msg.GetNoteId(), req.Msg.GetNotebookId())
		if err != nil {
			return err
		}
		q := db.New(tx)
		var target int64
		if onNote {
			noteID, err := h2ParseID(req.Msg.GetNoteId(), "note_id")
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
			notebookID, err := h2ParseID(req.Msg.GetNotebookId(), "notebook_id")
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
	err = h.h2Tx(ctx, false, func(tx pgx.Tx) error {
		onNote, err := h2ExactlyOneTarget(req.Msg.GetNoteId(), req.Msg.GetNotebookId())
		if err != nil {
			return err
		}
		q := db.New(tx)
		var shares []db.Share
		if onNote {
			note, _, err := h2VisibleNote(ctx, tx, caller, req.Msg.GetNoteId())
			if err != nil {
				return err
			}
			shares, err = q.SharesOnNotes(ctx, db.SharesOnNotesParams{FamilyID: caller.FamilyID, NoteIds: []int64{note.ID}})
			if err != nil {
				return err
			}
		} else {
			group, err := h2VisibleNotebook(ctx, tx, caller, req.Msg.GetNotebookId())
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
	err = h.h2Tx(ctx, false, func(tx pgx.Tx) error {
		q := db.New(tx)
		notes, err := q.ShareNotesSharedWithMe(ctx, db.ShareNotesSharedWithMeParams{
			FamilyID: caller.FamilyID, UserID: caller.User, RowLimit: h2PageSize(req.Msg.GetPageSize()),
		})
		if err != nil {
			return err
		}
		resp.Notes, err = h2NotesProto(ctx, tx, caller, notes)
		if err != nil {
			return err
		}
		groups, err := q.ShareNotebooksSharedWithMe(ctx, db.ShareNotebooksSharedWithMeParams{
			FamilyID: caller.FamilyID, UserID: caller.User,
		})
		if err != nil {
			return err
		}
		resp.Notebooks, err = h2NotebooksProto(ctx, tx, caller, groups)
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "list shared with me")
	}
	return connect.NewResponse(resp), nil
}

func (h *Handler) h2Announce(ctx context.Context, tx pgx.Tx, share db.Share) error {
	if share.Version != 0 {
		return nil
	}
	return outbox.Shared(ctx, db.New(tx), share, h.Now())
}

func h2Upsert(ctx context.Context, tx pgx.Tx, family pgtype.UUID, target int64, notebook bool, member pgtype.UUID,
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

func h2ShareMember(subject notesv1.ShareSubject, memberUserID string, me pgtype.UUID) (pgtype.UUID, error) {
	switch subject {
	case notesv1.ShareSubject_SHARE_SUBJECT_MEMBER:
		member, ok := members.JavaUUID(h2Trim(memberUserID))
		if !ok {
			return pgtype.UUID{}, InvalidArgument("member_user_id is required when subject is MEMBER")
		}
		if access.SameUser(member, me) {
			return pgtype.UUID{}, Refuse(ReasonAlreadyOwner, "you already own this")
		}
		return member, nil
	case notesv1.ShareSubject_SHARE_SUBJECT_FAMILY:
		if !h2Blank(memberUserID) {
			return pgtype.UUID{}, InvalidArgument("member_user_id must be empty when subject is FAMILY")
		}
		return pgtype.UUID{}, nil
	}
	return pgtype.UUID{}, InvalidArgument("subject must be MEMBER or FAMILY")
}

func h2Permission(permission notesv1.SharePermission) int16 {
	if permission == notesv1.SharePermission_SHARE_PERMISSION_EDIT {
		return access.PermissionEdit
	}
	return access.PermissionView
}

func h2MemberDetail(member pgtype.UUID) string {
	if !member.Valid {
		return ""
	}
	return pgconv.UUIDString(member)
}

func h2ExactlyOneTarget(noteID, notebookID string) (bool, error) {
	note := !h2Blank(noteID)
	notebook := !h2Blank(notebookID)
	if note == notebook {
		return false, InvalidArgument("exactly one of note_id and notebook_id is required")
	}
	return note, nil
}

func h2PageSize(requested int32) int32 {
	if requested > 0 {
		return min(requested, h2MaxPageSize)
	}
	return h2DefaultPageSize
}

func (h *Handler) h2Tx(ctx context.Context, write bool, fn func(tx pgx.Tx) error) error {
	if h.pool == nil {
		return errH2NoPool
	}
	opts := pgx.TxOptions{}
	if !write {
		opts.AccessMode = pgx.ReadOnly
	}
	return pgx.BeginTxFunc(ctx, h.pool, opts, fn)
}

func h2RequireUser(caller Caller) (pgtype.UUID, error) {
	if !caller.User.Valid {
		return pgtype.UUID{}, InvalidArgument("the caller's subject is not a user id")
	}
	return caller.User, nil
}

func h2VisibleNote(ctx context.Context, conn db.DBTX, caller Caller, raw string) (db.Note, access.NoteAccess, error) {
	id, err := h2ParseID(raw, "note_id")
	if err != nil {
		return db.Note{}, access.NoteAccess{}, err
	}
	rows, err := db.New(conn).ShareLiveNote(ctx, db.ShareLiveNoteParams{ID: id, FamilyID: caller.FamilyID})
	if err != nil {
		return db.Note{}, access.NoteAccess{}, err
	}
	if len(rows) == 0 {
		return db.Note{}, access.NoteAccess{}, NoteNotFound()
	}
	grants, err := h2NoteAccess(ctx, conn, caller, rows)
	if err != nil {
		return db.Note{}, access.NoteAccess{}, err
	}
	grant := grants[rows[0].ID]
	if !grant.Visible {
		return db.Note{}, access.NoteAccess{}, NoteNotFound()
	}
	return rows[0], grant, nil
}

func h2VisibleNotebook(ctx context.Context, conn db.DBTX, caller Caller, raw string) (db.Group, error) {
	id, err := h2ParseID(raw, "notebook_id")
	if err != nil {
		return db.Group{}, err
	}
	rows, err := db.New(conn).ShareNotebookByID(ctx, db.ShareNotebookByIDParams{ID: id, FamilyID: caller.FamilyID})
	if err != nil {
		return db.Group{}, err
	}
	if len(rows) == 0 {
		return db.Group{}, NotebookNotFound()
	}
	group := rows[0]
	grant, err := access.LoadNotebook(ctx, conn, caller.FamilyID, caller.User,
		access.Notebook{ID: group.ID, Owner: group.OwnerUserID, Home: group.Home})
	if err != nil {
		return db.Group{}, err
	}
	if !grant.Visible {
		return db.Group{}, NotebookNotFound()
	}
	return group, nil
}

func h2NoteAccess(ctx context.Context, conn db.DBTX, caller Caller, notes []db.Note) (map[int64]access.NoteAccess, error) {
	var groupIDs []int64
	seen := map[int64]bool{}
	for _, note := range notes {
		if note.GroupID != nil && !seen[*note.GroupID] {
			seen[*note.GroupID] = true
			groupIDs = append(groupIDs, *note.GroupID)
		}
	}
	groups := map[int64]*access.Notebook{}
	if len(groupIDs) > 0 {
		rows, err := db.New(conn).ShareNotebooksByIDs(ctx, groupIDs)
		if err != nil {
			return nil, err
		}
		for _, g := range rows {
			groups[g.ID] = &access.Notebook{ID: g.ID, Owner: g.OwnerUserID, Home: g.Home}
		}
	}
	subjects := make([]access.Note, 0, len(notes))
	for _, note := range notes {
		subject := access.Note{ID: note.ID, Owner: note.OwnerUserID}
		if note.GroupID != nil {
			subject.Notebook = groups[*note.GroupID]
		}
		subjects = append(subjects, subject)
	}
	return access.LoadNotes(ctx, conn, caller.FamilyID, caller.User, subjects)
}

func h2NotesProto(ctx context.Context, conn db.DBTX, caller Caller, notes []db.Note) ([]*notesv1.Note, error) {
	if len(notes) == 0 {
		return nil, nil
	}
	grants, err := h2NoteAccess(ctx, conn, caller, notes)
	if err != nil {
		return nil, err
	}
	starred := map[int64]bool{}
	if caller.User.Valid {
		ids := make([]int64, 0, len(notes))
		for _, note := range notes {
			ids = append(ids, note.ID)
		}
		rows, err := db.New(conn).ShareStarredAmong(ctx, db.ShareStarredAmongParams{UserID: caller.User, NoteIds: ids})
		if err != nil {
			return nil, err
		}
		for _, id := range rows {
			starred[id] = true
		}
	}
	out := make([]*notesv1.Note, 0, len(notes))
	for _, note := range notes {
		grant := grants[note.ID]
		out = append(out, convert.Note(note, convert.Access{CanEdit: grant.CanEdit, Shared: grant.Shared, Shares: grant.Shares},
			starred[note.ID]))
	}
	return out, nil
}

func h2NotebooksProto(ctx context.Context, conn db.DBTX, caller Caller, groups []db.Group) ([]*notesv1.Notebook, error) {
	out := make([]*notesv1.Notebook, 0, len(groups))
	q := db.New(conn)
	for _, group := range groups {
		count, err := q.ShareVisibleNoteCount(ctx, db.ShareVisibleNoteCountParams{
			FamilyID: caller.FamilyID, NotebookID: &group.ID, UserID: caller.User,
		})
		if err != nil {
			return nil, err
		}
		out = append(out, convert.Notebook(group, count))
	}
	return out, nil
}

func h2ParseID(raw, field string) (int64, error) {
	invalid := InvalidArgument(field + " is not a valid id")
	s := h2Trim(raw)
	negative := false
	if s != "" && (s[0] == '-' || s[0] == '+') {
		negative = s[0] == '-'
		s = s[1:]
	}
	if s == "" {
		return 0, invalid
	}
	limit := uint64(math.MaxInt64)
	if negative {
		limit++
	}
	var n uint64
	for _, r := range s {
		d := h2Digit(r)
		if d < 0 || n > (limit-uint64(d))/10 {
			return 0, invalid
		}
		n = n*10 + uint64(d)
	}
	if negative {
		return int64(-n), nil
	}
	return int64(n), nil
}

func h2Digit(r rune) int {
	if r >= '0' && r <= '9' {
		return int(r - '0')
	}
	if r > 0xffff || !unicode.Is(unicode.Nd, r) {
		return -1
	}
	zero := r
	for zero > 0 && unicode.Is(unicode.Nd, zero-1) {
		zero--
	}
	return int(r-zero) % 10
}

func h2Trim(s string) string {
	return strings.TrimFunc(s, func(r rune) bool { return r <= ' ' })
}

func h2Blank(s string) bool {
	for _, r := range s {
		if !h2Whitespace(r) {
			return false
		}
	}
	return true
}

func h2Whitespace(r rune) bool {
	switch r {
	case '\t', '\n', '\u000b', '\f', '\r', '\u001c', '\u001d', '\u001e', '\u001f':
		return true
	case ' ', ' ', ' ':
		return false
	}
	return unicode.In(r, unicode.Zs, unicode.Zl, unicode.Zp)
}
