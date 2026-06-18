package handler

import (
	"context"
	"errors"
	"math"
	"strings"
	"time"
	"unicode"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/access"
	"github.com/nnc/family-manager/services/notes/internal/convert"
)

const (
	defaultPageSize = 50
	maxPageSize     = 200
	trashRetention  = 30 * 24 * time.Hour
)

var (
	errNotJava  = errors.New("not a java value")
	errStaleRow = errors.New("notes: the row changed under an optimistic lock")
	errNoPool   = errors.New("notes: the handler has no database pool")
)

func (h *Handler) inTx(ctx context.Context, opts pgx.TxOptions, fn func(pgx.Tx) error) error {
	if h.pool == nil {
		return errNoPool
	}
	return pgx.BeginTxFunc(ctx, h.pool, opts, fn)
}

func (h *Handler) inWrite(ctx context.Context, fn func(pgx.Tx) error) error {
	return h.inTx(ctx, pgx.TxOptions{}, fn)
}

func (h *Handler) inRead(ctx context.Context, fn func(pgx.Tx) error) error {
	return h.inTx(ctx, pgx.TxOptions{AccessMode: pgx.ReadOnly}, fn)
}

func (h *Handler) at() pgtype.Timestamptz {
	return pgconv.TimestampFrom(h.now().Truncate(time.Microsecond))
}

func javaTrim(s string) string {
	return strings.TrimFunc(s, func(r rune) bool { return r <= ' ' })
}

func javaStrip(s string) string {
	return strings.TrimFunc(s, javaWhitespace)
}

func javaBlank(s string) bool {
	return strings.IndexFunc(s, func(r rune) bool { return !javaWhitespace(r) }) < 0
}

func javaWhitespace(r rune) bool {
	switch {
	case r >= '\t' && r <= '\r', r >= 0x1C && r <= 0x1F:
		return true
	case r == 0x00A0, r == 0x2007, r == 0x202F:
		return false
	}
	return unicode.In(r, unicode.Zs, unicode.Zl, unicode.Zp)
}

func utf16Len(s string) int {
	n := 0
	for _, r := range s {
		if r > 0xffff {
			n += 2
		} else {
			n++
		}
	}
	return n
}

func javaDigit(r rune, radix int) int {
	if r > 0xffff {
		return -1
	}
	switch {
	case r >= '0' && r <= '9':
		return int(r - '0')
	case radix == 16 && r >= 'a' && r <= 'f':
		return int(r-'a') + 10
	case radix == 16 && r >= 'A' && r <= 'F':
		return int(r-'A') + 10
	case radix == 16 && r >= 'Ａ' && r <= 'Ｆ':
		return int(r-'Ａ') + 10
	case radix == 16 && r >= 'ａ' && r <= 'ｆ':
		return int(r-'ａ') + 10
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

func javaParseLong(s string, radix int) (int64, error) {
	if s == "" {
		return 0, errNotJava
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
		return 0, errNotJava
	}
	multmin := limit / int64(radix)
	var result int64
	for _, r := range rest {
		d := javaDigit(r, radix)
		if d < 0 || result < multmin {
			return 0, errNotJava
		}
		result *= int64(radix)
		if result < limit+int64(d) {
			return 0, errNotJava
		}
		result -= int64(d)
	}
	if negative {
		return result, nil
	}
	return -result, nil
}

func javaUUID(s string) (uuid.UUID, error) {
	if utf16Len(s) > 36 {
		return uuid.UUID{}, errNotJava
	}
	parts := strings.Split(s, "-")
	if len(parts) != 5 {
		return uuid.UUID{}, errNotJava
	}
	var v [5]int64
	for i, part := range parts {
		n, err := javaParseLong(part, 16)
		if err != nil {
			return uuid.UUID{}, errNotJava
		}
		v[i] = n
	}
	msb := uint64(v[0])&0xffffffff<<32 | uint64(v[1])&0xffff<<16 | uint64(v[2])&0xffff
	lsb := uint64(v[3])&0xffff<<48 | uint64(v[4])&0xffffffffffff
	var out uuid.UUID
	for i := range 8 {
		out[i] = byte(msb >> (56 - 8*i))
		out[8+i] = byte(lsb >> (56 - 8*i))
	}
	return out, nil
}

func parseID(raw, field string) (int64, error) {
	id, err := javaParseLong(javaTrim(raw), 10)
	if err != nil {
		return 0, InvalidArgument(field + " is not a valid id")
	}
	return id, nil
}

func pageSize(requested int32) int32 {
	if requested > 0 {
		return min(requested, maxPageSize)
	}
	return defaultPageSize
}

type notebookRule func(access.NotebookAccess) bool

func notebookWith(ctx context.Context, tx pgx.Tx, c Caller, rawID string, allowed notebookRule, refusal, reason string) (db.Group, error) {
	id, err := parseID(rawID, "notebook_id")
	if err != nil {
		return db.Group{}, err
	}
	rows, err := db.New(tx).NotebookInFamily(ctx, db.NotebookInFamilyParams{ID: id, FamilyID: c.FamilyID})
	if err != nil {
		return db.Group{}, err
	}
	if len(rows) == 0 {
		return db.Group{}, NotebookNotFound()
	}
	group := rows[0]
	grant, err := access.LoadNotebook(ctx, tx, c.FamilyID, c.User,
		access.Notebook{ID: group.ID, Owner: group.OwnerUserID, Home: group.Home})
	if err != nil {
		return db.Group{}, err
	}
	if !grant.Visible {
		return db.Group{}, NotebookNotFound()
	}
	if !allowed(grant) {
		return db.Group{}, Refuse(reason, refusal)
	}
	return group, nil
}

func visibleNotebook(ctx context.Context, tx pgx.Tx, c Caller, rawID string) (db.Group, error) {
	return notebookWith(ctx, tx, c, rawID, func(access.NotebookAccess) bool { return true }, "", "")
}

func fileableNotebook(ctx context.Context, tx pgx.Tx, c Caller, rawID string) (db.Group, error) {
	return notebookWith(ctx, tx, c, rawID, func(g access.NotebookAccess) bool { return g.CanFile },
		"this notebook is shared with you to view, not to add notes to", ReasonViewOnly)
}

func managedNotebook(ctx context.Context, tx pgx.Tx, c Caller, rawID string) (db.Group, error) {
	return notebookWith(ctx, tx, c, rawID, func(g access.NotebookAccess) bool { return g.CanManage },
		"only the notebook's owner can do that", ReasonOwnerRequired)
}

func noteCount(ctx context.Context, tx pgx.Tx, c Caller, notebookID int64) (int64, error) {
	return db.New(tx).NotebookNoteCount(ctx, db.NotebookNoteCountParams{
		FamilyID: c.FamilyID, UserID: c.User, NotebookID: &notebookID,
	})
}

func notebooksProto(ctx context.Context, tx pgx.Tx, c Caller, groups []db.Group) ([]*notesv1.Notebook, error) {
	out := make([]*notesv1.Notebook, 0, len(groups))
	for _, group := range groups {
		count, err := noteCount(ctx, tx, c, group.ID)
		if err != nil {
			return nil, err
		}
		out = append(out, convert.Notebook(group, count))
	}
	return out, nil
}
