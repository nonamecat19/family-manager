package access

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/services/notes/db"
)

const (
	SubjectMember  int16 = 1
	SubjectFamily  int16 = 2
	PermissionView int16 = 1
	PermissionEdit int16 = 2
)

type Notebook struct {
	ID    int64
	Owner pgtype.UUID
	Home  bool
}

type Note struct {
	ID       int64
	Owner    pgtype.UUID
	Notebook *Notebook
}

type NoteAccess struct {
	Visible   bool
	CanEdit   bool
	CanManage bool
	Shared    bool
	Shares    []db.Share
}

type NotebookAccess struct {
	Visible   bool
	CanFile   bool
	CanManage bool
}

func SameUser(a, b pgtype.UUID) bool {
	return a.Valid && b.Valid && a.Bytes == b.Bytes
}

func Reaches(share db.Share, user pgtype.UUID) bool {
	return share.Subject == SubjectFamily || SameUser(user, share.MemberUserID)
}

func AllowsEdit(share db.Share) bool {
	return share.Permission == PermissionEdit
}

func EvaluateNote(note Note, user pgtype.UUID, direct, notebookShares []db.Share) NoteAccess {
	if !note.Owner.Valid {
		return NoteAccess{Visible: true, CanEdit: true, CanManage: true, Shared: false, Shares: direct}
	}
	through := throughNotebook(note.Notebook, note.Owner, notebookShares)
	mine := SameUser(note.Owner, user)
	visible := mine || reaches(direct, user, false) || reaches(through, user, false)
	if !visible {
		return NoteAccess{}
	}
	canEdit := mine || reaches(direct, user, true) || reaches(through, user, true)
	shared := len(direct) > 0 || len(through) > 0
	return NoteAccess{Visible: true, CanEdit: canEdit, CanManage: mine, Shared: shared, Shares: direct}
}

func throughNotebook(notebook *Notebook, noteOwner pgtype.UUID, shares []db.Share) []db.Share {
	if notebook == nil {
		return nil
	}
	if SameUser(noteOwner, notebook.Owner) {
		return shares
	}
	if !notebook.Home {
		return nil
	}
	var family []db.Share
	for _, share := range shares {
		if share.Subject == SubjectFamily {
			family = append(family, share)
		}
	}
	return family
}

func EvaluateNotebook(notebook Notebook, user pgtype.UUID, shares []db.Share) NotebookAccess {
	if !notebook.Owner.Valid || SameUser(notebook.Owner, user) {
		return NotebookAccess{Visible: true, CanFile: true, CanManage: true}
	}
	if !reaches(shares, user, false) {
		return NotebookAccess{}
	}
	return NotebookAccess{Visible: true, CanFile: reaches(shares, user, true), CanManage: false}
}

func reaches(shares []db.Share, user pgtype.UUID, edit bool) bool {
	for _, share := range shares {
		if Reaches(share, user) && (!edit || AllowsEdit(share)) {
			return true
		}
	}
	return false
}

func LoadNote(ctx context.Context, conn db.DBTX, family, user pgtype.UUID, note Note) (NoteAccess, error) {
	all, err := LoadNotes(ctx, conn, family, user, []Note{note})
	if err != nil {
		return NoteAccess{}, err
	}
	return all[note.ID], nil
}

func LoadNotes(ctx context.Context, conn db.DBTX, family, user pgtype.UUID, notes []Note) (map[int64]NoteAccess, error) {
	out := make(map[int64]NoteAccess, len(notes))
	if len(notes) == 0 {
		return out, nil
	}
	noteIDs := make([]int64, 0, len(notes))
	notebookIDs := make([]int64, 0, len(notes))
	seenNotes := make(map[int64]bool, len(notes))
	seenNotebooks := make(map[int64]bool, len(notes))
	for _, note := range notes {
		if !seenNotes[note.ID] {
			seenNotes[note.ID] = true
			noteIDs = append(noteIDs, note.ID)
		}
		if note.Notebook != nil && !seenNotebooks[note.Notebook.ID] {
			seenNotebooks[note.Notebook.ID] = true
			notebookIDs = append(notebookIDs, note.Notebook.ID)
		}
	}
	q := db.New(conn)
	directRows, err := q.SharesOnNotes(ctx, db.SharesOnNotesParams{FamilyID: family, NoteIds: noteIDs})
	if err != nil {
		return nil, fmt.Errorf("load note shares: %w", err)
	}
	direct := make(map[int64][]db.Share)
	for _, share := range directRows {
		if share.NoteID != nil {
			direct[*share.NoteID] = append(direct[*share.NoteID], share)
		}
	}
	byNotebook := make(map[int64][]db.Share)
	if len(notebookIDs) > 0 {
		rows, err := q.SharesOnNotebooks(ctx, db.SharesOnNotebooksParams{FamilyID: family, NotebookIds: notebookIDs})
		if err != nil {
			return nil, fmt.Errorf("load notebook shares: %w", err)
		}
		for _, share := range rows {
			if share.NotebookID != nil {
				byNotebook[*share.NotebookID] = append(byNotebook[*share.NotebookID], share)
			}
		}
	}
	for _, note := range notes {
		var notebookShares []db.Share
		if note.Notebook != nil {
			notebookShares = byNotebook[note.Notebook.ID]
		}
		out[note.ID] = EvaluateNote(note, user, direct[note.ID], notebookShares)
	}
	return out, nil
}

func LoadNotebook(ctx context.Context, conn db.DBTX, family, user pgtype.UUID, notebook Notebook) (NotebookAccess, error) {
	shares, err := db.New(conn).SharesOnNotebooks(ctx, db.SharesOnNotebooksParams{
		FamilyID: family, NotebookIds: []int64{notebook.ID},
	})
	if err != nil {
		return NotebookAccess{}, fmt.Errorf("load notebook shares: %w", err)
	}
	return EvaluateNotebook(notebook, user, shares), nil
}

func LockMember(ctx context.Context, tx pgx.Tx, family, user pgtype.UUID) error {
	if err := db.New(tx).LockMember(ctx, db.LockMemberParams{FamilyID: family, UserID: user}); err != nil {
		return fmt.Errorf("lock member: %w", err)
	}
	return nil
}

func RecordedRemoved(ctx context.Context, tx pgx.Tx, family, user pgtype.UUID) (bool, error) {
	if err := LockMember(ctx, tx, family, user); err != nil {
		return false, err
	}
	rows, err := db.New(tx).MemberRecordedRemoved(ctx, db.MemberRecordedRemovedParams{FamilyID: family, UserID: user})
	if err != nil {
		return false, fmt.Errorf("read member revision: %w", err)
	}
	return len(rows) > 0 && rows[0], nil
}

type Membership struct {
	Conn db.DBTX
}

func (m Membership) Ended(ctx context.Context, family, user pgtype.UUID, generation int64) (bool, error) {
	return db.New(m.Conn).MembershipEnded(ctx, db.MembershipEndedParams{
		FamilyID: family, UserID: user, Generation: generation,
	})
}

func VisibleNoteIDs(ctx context.Context, conn db.DBTX, family, user pgtype.UUID, ids []int64) ([]int64, error) {
	return db.New(conn).VisibleNoteIDs(ctx, db.VisibleNoteIDsParams{FamilyID: family, NoteIds: ids, UserID: user})
}

func VisibleNotebookIDs(ctx context.Context, conn db.DBTX, family, user pgtype.UUID, ids []int64) ([]int64, error) {
	return db.New(conn).VisibleNotebookIDs(ctx, db.VisibleNotebookIDsParams{
		FamilyID: family, NotebookIds: ids, UserID: user,
	})
}
