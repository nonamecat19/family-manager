package handler

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/access"
	"github.com/nnc/family-manager/services/notes/internal/convert"
	"github.com/nnc/family-manager/services/notes/internal/journal"
	"github.com/nnc/family-manager/services/notes/internal/merge"
)

const maxClientIDLength = 200

func (h *Handler) GetNote(ctx context.Context, req *connect.Request[notesv1.GetNoteRequest]) (*connect.Response[notesv1.GetNoteResponse], error) {
	var out *notesv1.Note
	err := h.inRead(ctx, func(tx pgx.Tx) error {
		c, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		seen, err := visibleNote(ctx, tx, c, req.Msg.GetNoteId())
		if err != nil {
			return err
		}
		out, err = presentNote(ctx, tx, c, seen.note, seen.access)
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "get note")
	}
	return connect.NewResponse(&notesv1.GetNoteResponse{Note: out}), nil
}

func (h *Handler) CreateNote(ctx context.Context, req *connect.Request[notesv1.CreateNoteRequest]) (*connect.Response[notesv1.CreateNoteResponse], error) {
	var out *notesv1.Note
	err := h.inWrite(ctx, func(tx pgx.Tx) error {
		c, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		out, err = h.createNote(ctx, tx, c, req.Msg)
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "create note")
	}
	return connect.NewResponse(&notesv1.CreateNoteResponse{Note: out}), nil
}

func (h *Handler) createNote(ctx context.Context, tx pgx.Tx, c Caller, req *notesv1.CreateNoteRequest) (*notesv1.Note, error) {
	q := db.New(tx)
	var clientID *string
	if !javaBlank(req.GetClientId()) && c.User.Valid {
		id := req.GetClientId()
		clientID = &id
	}
	if clientID != nil {
		if utf16Len(*clientID) > maxClientIDLength {
			return nil, InvalidArgument("client_id is too long")
		}
		key := c.Family() + "/" + pgconv.UUIDString(c.User) + "/" + *clientID
		if err := q.NoteLockCreation(ctx, key); err != nil {
			return nil, err
		}
		existing, err := q.NoteByClientID(ctx, db.NoteByClientIDParams{FamilyID: c.FamilyID, OwnerUserID: c.User, ClientID: clientID})
		if err != nil {
			return nil, err
		}
		if len(existing) > 0 {
			grant, _, err := noteAccess(ctx, tx, c, existing[0])
			if err != nil {
				return nil, err
			}
			return presentNote(ctx, tx, c, existing[0], grant)
		}
	}

	title := javaTrim(req.GetTitle())
	blocks := req.GetBlocks()
	if title == "" {
		title = convert.PreviewBlocks(blocks)
	}
	if javaBlank(title) {
		return nil, Refuse(ReasonTitleRequired, "a note needs a title or at least one block")
	}

	var groupID *int64
	if !javaBlank(req.GetNotebookId()) {
		group, err := fileableNotebook(ctx, tx, c, req.GetNotebookId())
		if err != nil {
			return nil, err
		}
		groupID = &group.ID
	}

	document := merge.NewDocument(title, 0, 0, nil, nil)
	if err := merge.Replace(document, title, blocks, false, newBlockID); err != nil {
		return nil, err
	}
	stored := document.Blocks()
	encoded, err := convert.EncodeBlocks(stored)
	if err != nil {
		return nil, err
	}
	plain := convert.ToPlainText(stored)
	saved, err := q.NoteInsert(ctx, db.NoteInsertParams{
		Title:              title,
		Content:            &plain,
		GroupID:            groupID,
		At:                 h.at(),
		FamilyID:           c.FamilyID,
		OwnerUserID:        c.User,
		Blocks:             &encoded,
		LastEditedByUserID: c.User,
		ClientID:           clientID,
		TitleRevision:      document.TitleRevision(),
		RevisionSeq:        document.Sequence(),
	})
	if err != nil {
		return nil, err
	}
	if err := h.record(ctx, tx, c, saved.ID, notesv1.ActivityKind_ACTIVITY_KIND_CREATED, ""); err != nil {
		return nil, err
	}
	grant, _, err := noteAccess(ctx, tx, c, saved)
	if err != nil {
		return nil, err
	}
	return presentNote(ctx, tx, c, saved, grant)
}

func (h *Handler) UpdateNote(ctx context.Context, req *connect.Request[notesv1.UpdateNoteRequest]) (*connect.Response[notesv1.UpdateNoteResponse], error) {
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
		if before.Version != req.Msg.GetExpectedVersion() {
			return Refuse(ReasonNoteChanged, fmt.Sprintf("note version mismatch: expected %d, current %d",
				req.Msg.GetExpectedVersion(), before.Version))
		}
		title := javaTrim(req.Msg.GetTitle())
		if title == "" {
			title = before.Title
		}
		document, err := loadDocument(ctx, tx, before)
		if err != nil {
			return err
		}
		previous := document.Blocks()
		if err := merge.Replace(document, title, req.Msg.GetBlocks(), false, newBlockID); err != nil {
			return err
		}
		edit := journal.ClassifyEdit(before.Title, previous, title, document.Blocks(), convert.Preview)

		after := before
		if documentChanged(before, document) {
			if err := h.versions().BeforeReplace(ctx, tx, snapshot(before), c.User); err != nil {
				return err
			}
			after.LastEditedByUserID = c.User
		}
		if err := saveDocument(ctx, tx, &after, document); err != nil {
			return err
		}
		if err := h.record(ctx, tx, c, before.ID, edit.Kind, edit.Detail); err != nil {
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
		return nil, h.Fail(ctx, err, "update note")
	}
	return connect.NewResponse(&notesv1.UpdateNoteResponse{Note: out}), nil
}

func (h *Handler) LinkBlockTask(ctx context.Context, req *connect.Request[notesv1.LinkBlockTaskRequest]) (*connect.Response[notesv1.LinkBlockTaskResponse], error) {
	out := &notesv1.LinkBlockTaskResponse{}
	err := h.inWrite(ctx, func(tx pgx.Tx) error {
		c, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		parsed, err := javaUUID(req.Msg.GetTaskId())
		if err != nil {
			return InvalidArgument("task_id is not a uuid")
		}
		taskID := parsed.String()
		if err := lockNote(ctx, tx, c, req.Msg.GetNoteId()); err != nil {
			return err
		}
		seen, err := editableNote(ctx, tx, c, req.Msg.GetNoteId())
		if err != nil {
			return err
		}
		document, err := loadDocument(ctx, tx, seen.note)
		if err != nil {
			return err
		}
		var block *notesv1.Block
		for _, candidate := range document.Blocks() {
			if candidate.GetId() == req.Msg.GetBlockId() {
				block = candidate
				break
			}
		}
		if block == nil {
			return NotFound("that block does not exist")
		}
		if block.GetType() != notesv1.BlockType_BLOCK_TYPE_TODO {
			return InvalidArgument("only a checklist item can become a task")
		}
		note := seen.note
		current := block.GetTaskId()
		if current == "" || current == req.Msg.GetReplacesTaskId() {
			if err := merge.Link(document, block.GetId(), taskID); err != nil {
				return err
			}
			after := note
			if err := saveDocument(ctx, tx, &after, document); err != nil {
				return err
			}
			note, err = h.flushNote(ctx, tx, seen.note, after)
			if err != nil {
				return err
			}
			current = taskID
		}
		out.Note, err = presentNote(ctx, tx, c, note, seen.access)
		out.TaskId = current
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "link block task")
	}
	return connect.NewResponse(out), nil
}

func (h *Handler) MoveNote(ctx context.Context, req *connect.Request[notesv1.MoveNoteRequest]) (*connect.Response[notesv1.MoveNoteResponse], error) {
	var out *notesv1.Note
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
		after.GroupID = nil
		if !javaBlank(req.Msg.GetNotebookId()) {
			group, err := fileableNotebook(ctx, tx, c, req.Msg.GetNotebookId())
			if err != nil {
				return err
			}
			after.GroupID = &group.ID
		}
		flushed, err := h.flushNote(ctx, tx, seen.note, after)
		if err != nil {
			return err
		}
		grant, _, err := noteAccess(ctx, tx, c, flushed)
		if err != nil {
			return err
		}
		out, err = presentNote(ctx, tx, c, flushed, grant)
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "move note")
	}
	return connect.NewResponse(&notesv1.MoveNoteResponse{Note: out}), nil
}

func (h *Handler) ToggleStar(ctx context.Context, req *connect.Request[notesv1.ToggleStarRequest]) (*connect.Response[notesv1.ToggleStarResponse], error) {
	var out *notesv1.Note
	err := h.inWrite(ctx, func(tx pgx.Tx) error {
		c, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		seen, err := visibleNote(ctx, tx, c, req.Msg.GetNoteId())
		if err != nil {
			return err
		}
		user, err := requireUser(c)
		if err != nil {
			return err
		}
		q := db.New(tx)
		if req.Msg.GetStarred() {
			err = q.NoteStarAdd(ctx, db.NoteStarAddParams{NoteID: seen.note.ID, UserID: user})
		} else {
			err = q.NoteStarRemove(ctx, db.NoteStarRemoveParams{NoteID: seen.note.ID, UserID: user})
		}
		if err != nil {
			return err
		}
		if access.SameUser(user, seen.note.OwnerUserID) {
			if err := q.NoteStarOwnerFlag(ctx, db.NoteStarOwnerFlagParams{Starred: req.Msg.GetStarred(), ID: seen.note.ID}); err != nil {
				return err
			}
		}
		out, err = presentNote(ctx, tx, c, seen.note, seen.access)
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "toggle star")
	}
	return connect.NewResponse(&notesv1.ToggleStarResponse{Note: out}), nil
}

func (h *Handler) ArchiveNote(ctx context.Context, req *connect.Request[notesv1.ArchiveNoteRequest]) (*connect.Response[notesv1.ArchiveNoteResponse], error) {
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
		after := seen.note
		after.Archived = req.Msg.GetArchived()
		out, err = presentNote(ctx, tx, c, after, seen.access)
		if err != nil {
			return err
		}
		_, err = h.flushNote(ctx, tx, seen.note, after)
		return err
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "archive note")
	}
	return connect.NewResponse(&notesv1.ArchiveNoteResponse{Note: out}), nil
}

func (h *Handler) ListNotes(ctx context.Context, req *connect.Request[notesv1.ListNotesRequest]) (*connect.Response[notesv1.ListNotesResponse], error) {
	out := &notesv1.ListNotesResponse{}
	err := h.inRead(ctx, func(tx pgx.Tx) error {
		c, err := h.Caller(ctx)
		if err != nil {
			return err
		}
		return h.listNotes(ctx, tx, c, req.Msg, out)
	})
	if err != nil {
		return nil, h.Fail(ctx, err, "list notes")
	}
	return connect.NewResponse(out), nil
}

const noteColumns = "n.id, n.title, n.content, n.status, n.priority, n.parent_id, n.group_id, n.version, n.created_at, " +
	"n.updated_at, n.family_id, n.owner_user_id, n.starred, n.archived, n.blocks, n.deleted_at, " +
	"n.last_edited_by_user_id, n.client_id, n.title_revision, n.revision_seq"

const visibleNotePredicate = "n.deleted_at IS NULL AND (n.owner_user_id IS NULL" +
	" OR n.owner_user_id = $2::uuid" +
	" OR EXISTS (SELECT 1 FROM shares s WHERE s.note_id = n.id AND (s.subject = 2 OR s.member_user_id = $2::uuid))" +
	" OR EXISTS (SELECT 1 FROM shares s CROSS JOIN groups ng WHERE ng.id = s.notebook_id AND s.notebook_id = n.group_id" +
	" AND (ng.owner_user_id = n.owner_user_id OR (ng.home AND s.subject = 2))" +
	" AND (s.subject = 2 OR s.member_user_id = $2::uuid)))"

type sqlArgs struct {
	values []any
}

func (a *sqlArgs) add(v any) string {
	a.values = append(a.values, v)
	return "$" + strconv.Itoa(len(a.values))
}

func (h *Handler) listNotes(ctx context.Context, tx pgx.Tx, c Caller, req *notesv1.ListNotesRequest, out *notesv1.ListNotesResponse) error {
	size := pageSize(req.GetPageSize())
	var notebookID *int64
	if !javaBlank(req.GetNotebookId()) {
		id, err := parseID(req.GetNotebookId(), "notebook_id")
		if err != nil {
			return err
		}
		notebookID = &id
	}
	trashed := req.GetTrashedOnly()
	args := &sqlArgs{values: []any{c.FamilyID, c.User}}
	where := []string{"n.family_id = $1::uuid"}
	if trashed {
		cutoff := pgconv.TimestampFrom(h.now().Add(-trashRetention).Round(time.Microsecond))
		where = append(where, "n.deleted_at > "+args.add(cutoff)+"::timestamptz",
			"(n.owner_user_id IS NULL OR n.owner_user_id = $2::uuid)")
	} else {
		where = append(where, visibleNotePredicate)
	}
	if notebookID != nil {
		where = append(where, "n.group_id = "+args.add(*notebookID)+"::bigint")
	}
	switch {
	case !trashed && req.GetArchivedOnly():
		where = append(where, "n.archived")
	case !trashed && !req.GetIncludeArchived():
		where = append(where, "NOT n.archived")
	}
	if req.GetStarredOnly() {
		where = append(where, "EXISTS (SELECT 1 FROM note_stars st WHERE st.note_id = n.id AND st.user_id = $2::uuid)")
	}
	if req.GetInboxOnly() {
		where = append(where, "n.owner_user_id = $2::uuid AND n.group_id IS NULL")
	}
	if req.GetSharedOnly() && !trashed {
		where = append(where, visibleNotePredicate,
			"n.owner_user_id IS NOT NULL AND NOT COALESCE(n.owner_user_id = $2::uuid, false)")
	}
	sort := convert.NormalizeSort(req.GetSort())
	if req.GetPageToken() != "" {
		cursor, err := convert.DecodeNoteCursor(req.GetPageToken(), req.GetSort())
		if err != nil {
			return InvalidArgument("page_token is not valid")
		}
		id := args.add(cursor.ID)
		switch cursor.Sort {
		case notesv1.NoteSort_NOTE_SORT_TITLE:
			value := args.add(cursor.Value)
			where = append(where, "(n.title > "+value+"::text OR (n.title = "+value+"::text AND n.id > "+id+"::bigint))")
		default:
			at, err := cursor.At()
			if err != nil {
				return InvalidArgument("page_token is not valid")
			}
			column := "n.updated_at"
			if cursor.Sort == notesv1.NoteSort_NOTE_SORT_CREATED {
				column = "n.created_at"
			}
			value := args.add(pgconv.TimestampFrom(at.Round(time.Microsecond)))
			where = append(where, "("+column+" < "+value+"::timestamptz OR ("+column+" = "+value+
				"::timestamptz AND n.id < "+id+"::bigint))")
		}
	}
	order := "n.updated_at DESC, n.id DESC"
	switch sort {
	case notesv1.NoteSort_NOTE_SORT_CREATED:
		order = "n.created_at DESC, n.id DESC"
	case notesv1.NoteSort_NOTE_SORT_TITLE:
		order = "n.title, n.id"
	}
	limit := args.add(int64(size) + 1)
	query := "SELECT " + noteColumns + " FROM notes n WHERE " + strings.Join(where, " AND ") +
		" ORDER BY " + order + " LIMIT " + limit + "::bigint"
	fetched, err := scanNotes(ctx, tx, query, args.values...)
	if err != nil {
		return err
	}
	more := len(fetched) > int(size)
	page := fetched
	if more {
		page = fetched[:size]
	}
	out.Notes, err = notesProto(ctx, tx, c, page)
	if err != nil {
		return err
	}
	if more {
		last := page[len(page)-1]
		out.NextPageToken = convert.NoteCursorAfter(req.GetSort(), convert.NoteKey{
			ID: last.ID, Title: last.Title, CreatedAt: last.CreatedAt.Time, UpdatedAt: last.UpdatedAt.Time,
		}).Encode()
	}
	return nil
}

func scanNotes(ctx context.Context, tx pgx.Tx, query string, args ...any) ([]db.Note, error) {
	rows, err := tx.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var notes []db.Note
	for rows.Next() {
		var n db.Note
		if err := rows.Scan(&n.ID, &n.Title, &n.Content, &n.Status, &n.Priority, &n.ParentID, &n.GroupID, &n.Version,
			&n.CreatedAt, &n.UpdatedAt, &n.FamilyID, &n.OwnerUserID, &n.Starred, &n.Archived, &n.Blocks, &n.DeletedAt,
			&n.LastEditedByUserID, &n.ClientID, &n.TitleRevision, &n.RevisionSeq); err != nil {
			return nil, err
		}
		notes = append(notes, n)
	}
	return notes, rows.Err()
}

type seenNote struct {
	note     db.Note
	notebook *db.Group
	access   access.NoteAccess
}

func requireUser(c Caller) (pgtype.UUID, error) {
	if !c.User.Valid {
		return pgtype.UUID{}, InvalidArgument("the caller's subject is not a user id")
	}
	return c.User, nil
}

func newBlockID() string {
	return "s-" + uuid.NewString()
}

func storedBlocks(note db.Note) []*notesv1.Block {
	return convert.DecodeBlocks(deref(note.Blocks), deref(note.Content))
}

func canonicalBlocks(blocks, content *string) (string, error) {
	return convert.EncodeBlocks(convert.DecodeBlocks(deref(blocks), deref(content)))
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func (h *Handler) versions() journal.Versions {
	return journal.Versions{Canonical: canonicalBlocks, Now: h.now}
}

func snapshot(note db.Note) journal.NoteSnapshot {
	return journal.NoteSnapshot{
		ID: note.ID, FamilyID: note.FamilyID, Title: note.Title, Blocks: note.Blocks, Content: note.Content,
		Owner: note.OwnerUserID, LastEditedBy: note.LastEditedByUserID,
	}
}

func (h *Handler) record(ctx context.Context, tx pgx.Tx, c Caller, noteID int64, kind notesv1.ActivityKind, detail string) error {
	actor, err := requireUser(c)
	if err != nil {
		return err
	}
	_, err = journal.Record(ctx, tx, c.FamilyID, noteID, actor, kind, detail, h.now().Truncate(time.Microsecond))
	return err
}

func lockNote(ctx context.Context, tx pgx.Tx, c Caller, rawID string) error {
	id, err := parseID(rawID, "note_id")
	if err != nil {
		return err
	}
	return db.New(tx).NoteLockForWrite(ctx, db.NoteLockForWriteParams{ID: id, FamilyID: c.FamilyID})
}

func notebookOf(ctx context.Context, tx pgx.Tx, note db.Note) (*db.Group, error) {
	if note.GroupID == nil {
		return nil, nil
	}
	rows, err := db.New(tx).NotebooksByIDs(ctx, []int64{*note.GroupID})
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	return &rows[0], nil
}

func accessNote(note db.Note, notebook *db.Group) access.Note {
	out := access.Note{ID: note.ID, Owner: note.OwnerUserID}
	if notebook != nil {
		out.Notebook = &access.Notebook{ID: notebook.ID, Owner: notebook.OwnerUserID, Home: notebook.Home}
	}
	return out
}

func noteAccess(ctx context.Context, tx pgx.Tx, c Caller, note db.Note) (access.NoteAccess, *db.Group, error) {
	notebook, err := notebookOf(ctx, tx, note)
	if err != nil {
		return access.NoteAccess{}, nil, err
	}
	grant, err := access.LoadNote(ctx, tx, c.FamilyID, c.User, accessNote(note, notebook))
	return grant, notebook, err
}

func visibleNote(ctx context.Context, tx pgx.Tx, c Caller, rawID string) (seenNote, error) {
	id, err := parseID(rawID, "note_id")
	if err != nil {
		return seenNote{}, err
	}
	rows, err := db.New(tx).NoteLiveInFamily(ctx, db.NoteLiveInFamilyParams{ID: id, FamilyID: c.FamilyID})
	if err != nil {
		return seenNote{}, err
	}
	if len(rows) == 0 {
		return seenNote{}, NoteNotFound()
	}
	grant, notebook, err := noteAccess(ctx, tx, c, rows[0])
	if err != nil {
		return seenNote{}, err
	}
	if !grant.Visible {
		return seenNote{}, NoteNotFound()
	}
	return seenNote{note: rows[0], notebook: notebook, access: grant}, nil
}

func canSee(ctx context.Context, tx pgx.Tx, c Caller, noteID int64) (bool, error) {
	rows, err := db.New(tx).NoteLiveInFamily(ctx, db.NoteLiveInFamilyParams{ID: noteID, FamilyID: c.FamilyID})
	if err != nil || len(rows) == 0 {
		return false, err
	}
	grant, _, err := noteAccess(ctx, tx, c, rows[0])
	if err != nil {
		return false, err
	}
	return grant.Visible, nil
}

func editableNote(ctx context.Context, tx pgx.Tx, c Caller, rawID string) (seenNote, error) {
	seen, err := visibleNote(ctx, tx, c, rawID)
	if err != nil {
		return seenNote{}, err
	}
	if !seen.access.CanEdit {
		return seenNote{}, Refuse(ReasonViewOnly, "this note is shared with you to view, not to edit")
	}
	return seen, nil
}

func managedNote(ctx context.Context, tx pgx.Tx, c Caller, rawID string) (seenNote, error) {
	seen, err := visibleNote(ctx, tx, c, rawID)
	if err != nil {
		return seenNote{}, err
	}
	if !seen.access.CanManage {
		return seenNote{}, Refuse(ReasonOwnerRequired, "only the note's owner can do that")
	}
	return seen, nil
}

func starredAmong(ctx context.Context, tx pgx.Tx, user pgtype.UUID, ids []int64) (map[int64]bool, error) {
	out := map[int64]bool{}
	if !user.Valid || len(ids) == 0 {
		return out, nil
	}
	rows, err := db.New(tx).NoteStarredAmong(ctx, db.NoteStarredAmongParams{UserID: user, NoteIds: ids})
	if err != nil {
		return nil, err
	}
	for _, id := range rows {
		out[id] = true
	}
	return out, nil
}

func presentNote(ctx context.Context, tx pgx.Tx, c Caller, note db.Note, grant access.NoteAccess) (*notesv1.Note, error) {
	starred, err := starredAmong(ctx, tx, c.User, []int64{note.ID})
	if err != nil {
		return nil, err
	}
	return convert.Note(note, convert.Access{CanEdit: grant.CanEdit, Shared: grant.Shared, Shares: grant.Shares},
		starred[note.ID]), nil
}

func notesProto(ctx context.Context, tx pgx.Tx, c Caller, notes []db.Note) ([]*notesv1.Note, error) {
	out := make([]*notesv1.Note, 0, len(notes))
	if len(notes) == 0 {
		return out, nil
	}
	var groupIDs []int64
	seen := map[int64]bool{}
	for _, note := range notes {
		if note.GroupID != nil && !seen[*note.GroupID] {
			seen[*note.GroupID] = true
			groupIDs = append(groupIDs, *note.GroupID)
		}
	}
	groups := map[int64]*db.Group{}
	if len(groupIDs) > 0 {
		rows, err := db.New(tx).NotebooksByIDs(ctx, groupIDs)
		if err != nil {
			return nil, err
		}
		for i := range rows {
			groups[rows[i].ID] = &rows[i]
		}
	}
	refs := make([]access.Note, 0, len(notes))
	ids := make([]int64, 0, len(notes))
	for _, note := range notes {
		var group *db.Group
		if note.GroupID != nil {
			group = groups[*note.GroupID]
		}
		refs = append(refs, accessNote(note, group))
		ids = append(ids, note.ID)
	}
	grants, err := access.LoadNotes(ctx, tx, c.FamilyID, c.User, refs)
	if err != nil {
		return nil, err
	}
	starred, err := starredAmong(ctx, tx, c.User, ids)
	if err != nil {
		return nil, err
	}
	for _, note := range notes {
		grant := grants[note.ID]
		out = append(out, convert.Note(note,
			convert.Access{CanEdit: grant.CanEdit, Shared: grant.Shared, Shares: grant.Shares}, starred[note.ID]))
	}
	return out, nil
}

func loadDocument(ctx context.Context, tx pgx.Tx, note db.Note) (*merge.Document, error) {
	rows, err := db.New(tx).NoteTombstones(ctx, note.ID)
	if err != nil {
		return nil, err
	}
	tombstones := make(map[string]string, len(rows))
	for _, row := range rows {
		tombstones[row.BlockID] = row.AfterBlockID
	}
	return merge.NewDocument(note.Title, note.TitleRevision, note.RevisionSeq, storedBlocks(note), tombstones), nil
}

func documentChanged(note db.Note, document *merge.Document) bool {
	if note.Title != document.Title() {
		return true
	}
	return !sameBlocks(storedBlocks(note), document.Blocks())
}

func sameBlocks(a, b []*notesv1.Block) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if !proto.Equal(a[i], b[i]) {
			return false
		}
	}
	return true
}

func saveDocument(ctx context.Context, tx pgx.Tx, note *db.Note, document *merge.Document) error {
	if !documentChanged(*note, document) && note.RevisionSeq == document.Sequence() {
		return nil
	}
	q := db.New(tx)
	if err := q.NoteTombstonesClear(ctx, note.ID); err != nil {
		return err
	}
	for blockID, after := range document.Tombstones() {
		if err := q.NoteTombstoneAdd(ctx, db.NoteTombstoneAddParams{NoteID: note.ID, BlockID: blockID, AfterBlockID: after}); err != nil {
			return err
		}
	}
	blocks := document.Blocks()
	encoded, err := convert.EncodeBlocks(blocks)
	if err != nil {
		return err
	}
	plain := convert.ToPlainText(blocks)
	note.Title = document.Title()
	note.Blocks = &encoded
	note.Content = &plain
	note.TitleRevision = document.TitleRevision()
	note.RevisionSeq = document.Sequence()
	return nil
}

func sameInt64(a, b *int64) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

func sameText(a, b *string) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

func sameUUID(a, b pgtype.UUID) bool {
	return a.Valid == b.Valid && (!a.Valid || a.Bytes == b.Bytes)
}

func sameInstant(a, b pgtype.Timestamptz) bool {
	return a.Valid == b.Valid && (!a.Valid || a.Time.Equal(b.Time))
}

func noteDirty(before, after db.Note) bool {
	return before.Title != after.Title ||
		!sameText(before.Content, after.Content) ||
		before.Status != after.Status ||
		before.Priority != after.Priority ||
		!sameInt64(before.ParentID, after.ParentID) ||
		!sameInt64(before.GroupID, after.GroupID) ||
		!sameUUID(before.OwnerUserID, after.OwnerUserID) ||
		before.Archived != after.Archived ||
		!sameText(before.Blocks, after.Blocks) ||
		!sameInstant(before.DeletedAt, after.DeletedAt) ||
		!sameUUID(before.LastEditedByUserID, after.LastEditedByUserID) ||
		before.TitleRevision != after.TitleRevision ||
		before.RevisionSeq != after.RevisionSeq
}

func (h *Handler) flushNote(ctx context.Context, tx pgx.Tx, before, after db.Note) (db.Note, error) {
	if !noteDirty(before, after) {
		return after, nil
	}
	rows, err := db.New(tx).NoteUpdate(ctx, db.NoteUpdateParams{
		Title:              after.Title,
		Content:            after.Content,
		Status:             after.Status,
		Priority:           after.Priority,
		ParentID:           after.ParentID,
		GroupID:            after.GroupID,
		At:                 h.at(),
		OwnerUserID:        after.OwnerUserID,
		Archived:           after.Archived,
		Blocks:             after.Blocks,
		DeletedAt:          after.DeletedAt,
		LastEditedByUserID: after.LastEditedByUserID,
		TitleRevision:      after.TitleRevision,
		RevisionSeq:        after.RevisionSeq,
		ID:                 after.ID,
		Version:            before.Version,
	})
	if err != nil {
		return db.Note{}, err
	}
	if len(rows) == 0 {
		return db.Note{}, errStaleRow
	}
	return rows[0], nil
}
