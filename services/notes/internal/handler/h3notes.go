package handler

import (
	"context"
	"errors"
	"fmt"
	"math"
	"time"
	"unicode"
	"unicode/utf16"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/types/known/timestamppb"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/access"
	"github.com/nnc/family-manager/services/notes/internal/convert"
)

type h3Seen struct {
	note          db.Note
	notebookTitle string
	access        access.NoteAccess
}

var errH3NoPool = errors.New("notes: the handler has no database pool")

func (h *Handler) h3InTx(ctx context.Context, readOnly bool, fn func(pgx.Tx) error) error {
	if h.pool == nil {
		return errH3NoPool
	}
	opts := pgx.TxOptions{}
	if readOnly {
		opts.AccessMode = pgx.ReadOnly
	}
	return pgx.BeginTxFunc(ctx, h.pool, opts, fn)
}

func h3RequireUser(caller Caller) (pgtype.UUID, error) {
	if !caller.User.Valid {
		return pgtype.UUID{}, InvalidArgument("the caller's subject is not a user id")
	}
	return caller.User, nil
}

func h3JavaTrim(s string) string {
	start, end := 0, len(s)
	for start < end && s[start] <= ' ' {
		start++
	}
	for end > start && s[end-1] <= ' ' {
		end--
	}
	return s[start:end]
}

func h3JavaWhitespace(r rune) bool {
	switch {
	case r >= '\t' && r <= '\r', r >= 0x1C && r <= 0x1F:
		return true
	case r == 0x00A0, r == 0x2007, r == 0x202F:
		return false
	}
	return unicode.In(r, unicode.Zs, unicode.Zl, unicode.Zp)
}

func h3JavaBlank(s string) bool {
	for _, r := range s {
		if !h3JavaWhitespace(r) {
			return false
		}
	}
	return true
}

func h3UTF16Length(s string) int {
	n := 0
	for _, r := range s {
		n += utf16.RuneLen(r)
	}
	return n
}

func h3JavaDigit(r rune) int {
	if r > 0xffff {
		return -1
	}
	if r >= '0' && r <= '9' {
		return int(r - '0')
	}
	if !unicode.Is(unicode.Nd, r) {
		return -1
	}
	zero := r
	for zero > 0 && unicode.Is(unicode.Nd, zero-1) {
		zero--
	}
	return int(r-zero) % 10
}

func h3JavaLong(s string) (int64, bool) {
	if s == "" {
		return 0, false
	}
	negative := false
	limit := int64(-math.MaxInt64)
	rest := s
	switch s[0] {
	case '-':
		negative = true
		limit = math.MinInt64
		rest = s[1:]
	case '+':
		rest = s[1:]
	}
	if rest == "" {
		return 0, false
	}
	multmin := limit / 10
	var result int64
	for _, r := range rest {
		d := h3JavaDigit(r)
		if d < 0 || result < multmin {
			return 0, false
		}
		result *= 10
		if result < limit+int64(d) {
			return 0, false
		}
		result -= int64(d)
	}
	if negative {
		return result, true
	}
	return -result, true
}

func h3ParseID(raw, field string) (int64, error) {
	id, ok := h3JavaLong(h3JavaTrim(raw))
	if !ok {
		return 0, InvalidArgument(field + " is not a valid id")
	}
	return id, nil
}

func h3LockNote(ctx context.Context, tx pgx.Tx, family pgtype.UUID, rawID string) error {
	id, err := h3ParseID(rawID, "note_id")
	if err != nil {
		return err
	}
	if _, err := db.New(tx).H3LockNote(ctx, db.H3LockNoteParams{ID: id, FamilyID: family}); err != nil {
		return fmt.Errorf("lock note: %w", err)
	}
	return nil
}

func h3LoadLive(ctx context.Context, tx pgx.Tx, family, user pgtype.UUID, id int64) (h3Seen, bool, error) {
	rows, err := db.New(tx).H3LiveNote(ctx, db.H3LiveNoteParams{ID: id, FamilyID: family})
	if err != nil {
		return h3Seen{}, false, fmt.Errorf("load note: %w", err)
	}
	if len(rows) == 0 {
		return h3Seen{}, false, nil
	}
	row := rows[0]
	subject := access.Note{ID: row.Note.ID, Owner: row.Note.OwnerUserID}
	seen := h3Seen{note: row.Note}
	if row.NotebookID != nil {
		subject.Notebook = &access.Notebook{ID: *row.NotebookID, Owner: row.NotebookOwnerUserID, Home: row.NotebookHome != nil && *row.NotebookHome}
		if row.NotebookTitle != nil {
			seen.notebookTitle = *row.NotebookTitle
		}
	}
	grant, err := access.LoadNote(ctx, tx, family, user, subject)
	if err != nil {
		return h3Seen{}, false, err
	}
	seen.access = grant
	return seen, true, nil
}

func h3VisibleNote(ctx context.Context, tx pgx.Tx, caller Caller, rawID string) (h3Seen, error) {
	id, err := h3ParseID(rawID, "note_id")
	if err != nil {
		return h3Seen{}, err
	}
	seen, found, err := h3LoadLive(ctx, tx, caller.FamilyID, caller.User, id)
	if err != nil {
		return h3Seen{}, err
	}
	if !found || !seen.access.Visible {
		return h3Seen{}, NoteNotFound()
	}
	return seen, nil
}

func h3EditableNote(ctx context.Context, tx pgx.Tx, caller Caller, rawID string) (h3Seen, error) {
	seen, err := h3VisibleNote(ctx, tx, caller, rawID)
	if err != nil {
		return h3Seen{}, err
	}
	if !seen.access.CanEdit {
		return h3Seen{}, Refuse(ReasonViewOnly, "this note is shared with you to view, not to edit")
	}
	return seen, nil
}

func h3CanSee(ctx context.Context, tx pgx.Tx, caller Caller, noteID int64) (bool, error) {
	seen, found, err := h3LoadLive(ctx, tx, caller.FamilyID, caller.User, noteID)
	if err != nil {
		return false, err
	}
	return found && seen.access.Visible, nil
}

func h3Present(ctx context.Context, tx pgx.Tx, caller Caller, note db.Note, grant access.NoteAccess) (*notesv1.Note, error) {
	starred := false
	if caller.User.Valid {
		var err error
		starred, err = db.New(tx).H3Starred(ctx, db.H3StarredParams{NoteID: note.ID, UserID: caller.User})
		if err != nil {
			return nil, fmt.Errorf("load star: %w", err)
		}
	}
	return convert.Note(note, convert.Access{CanEdit: grant.CanEdit, Shared: grant.Shared, Shares: grant.Shares}, starred), nil
}

func h3Timestamp(t time.Time) *timestamppb.Timestamp {
	return timestamppb.New(t)
}
