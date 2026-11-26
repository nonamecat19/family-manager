package journal

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf16"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

const (
	maxSearchTerms      = 8
	maxSearchTermLength = 100
)

const apostrophes = "'’ʼ‘′`´"

type Matches struct {
	ByTitle   []int64
	Elsewhere []int64
}

func FindNotes(ctx context.Context, tx pgx.Tx, family pgtype.UUID, query string) (Matches, error) {
	matches := Matches{ByTitle: []int64{}, Elsewhere: []int64{}}
	terms := SearchTerms(query)
	if len(terms) == 0 {
		return matches, nil
	}
	args := []any{family}
	title := make([]string, 0, len(terms))
	anywhere := make([]string, 0, len(terms))
	for _, term := range terms {
		args = append(args, term, "%"+escapeLike(term)+"%")
		termParam := "search_fold($" + strconv.Itoa(len(args)-1) + "::text)"
		likeParam := "search_fold($" + strconv.Itoa(len(args)) + "::text)"
		title = append(title, "(title LIKE "+likeParam+" OR "+termParam+" <% title)")
		anywhere = append(anywhere, "(document @@ plainto_tsquery('simple', "+termParam+")"+
			" OR title LIKE "+likeParam+" OR body LIKE "+likeParam+
			" OR "+termParam+" <% title OR "+termParam+" <% body)")
	}
	if _, err := tx.Exec(ctx, "SET LOCAL pg_trgm.word_similarity_threshold = 0.45"); err != nil {
		return Matches{}, fmt.Errorf("search threshold: %w", err)
	}
	if _, err := tx.Exec(ctx, "SET LOCAL enable_seqscan = off"); err != nil {
		return Matches{}, fmt.Errorf("search plan: %w", err)
	}
	sql := "SELECT note_id, in_title FROM (SELECT note_id, family_id, (" + strings.Join(title, " AND ") +
		") AS in_title FROM note_search WHERE " + strings.Join(anywhere, " AND ") +
		" OFFSET 0) matched WHERE family_id = $1::uuid"
	rows, err := tx.Query(ctx, sql, args...)
	if err != nil {
		return Matches{}, fmt.Errorf("search: %w", err)
	}
	for rows.Next() {
		var id int64
		var inTitle bool
		if err := rows.Scan(&id, &inTitle); err != nil {
			rows.Close()
			return Matches{}, fmt.Errorf("search row: %w", err)
		}
		if inTitle {
			matches.ByTitle = append(matches.ByTitle, id)
		} else {
			matches.Elsewhere = append(matches.Elsewhere, id)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return Matches{}, fmt.Errorf("search rows: %w", err)
	}
	if _, err := tx.Exec(ctx, "SET LOCAL enable_seqscan = on"); err != nil {
		return Matches{}, fmt.Errorf("search plan reset: %w", err)
	}
	return matches, nil
}

func escapeLike(term string) string {
	term = strings.ReplaceAll(term, `\`, `\\`)
	term = strings.ReplaceAll(term, "%", `\%`)
	return strings.ReplaceAll(term, "_", `\_`)
}

func SearchTerms(query string) []string {
	stripped := strings.TrimFunc(query, javaWhitespace)
	fields := strings.FieldsFunc(stripped, func(r rune) bool { return unicode.Is(unicode.White_Space, r) })
	terms := make([]string, 0, maxSearchTerms)
	for _, field := range fields {
		if strings.IndexFunc(field, notApostrophe) < 0 {
			continue
		}
		terms = append(terms, truncateUTF16(field, maxSearchTermLength))
		if len(terms) == maxSearchTerms {
			break
		}
	}
	return terms
}

func notApostrophe(r rune) bool {
	return !strings.ContainsRune(apostrophes, r)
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

func truncateUTF16(term string, limit int) string {
	units := utf16.Encode([]rune(term))
	if len(units) <= limit {
		return term
	}
	cut := units[:limit]
	if utf16.IsSurrogate(rune(cut[limit-1])) && cut[limit-1] < 0xDC00 {
		return string(utf16.Decode(cut[:limit-1])) + "?"
	}
	return string(utf16.Decode(cut))
}
