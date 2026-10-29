package convert

import (
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

var (
	ErrNoteCursor   = errors.New("page_token is not valid")
	ErrChangeCursor = errors.New("cursor is not valid")
)

func NormalizeSort(sort notesv1.NoteSort) notesv1.NoteSort {
	switch sort {
	case notesv1.NoteSort_NOTE_SORT_CREATED, notesv1.NoteSort_NOTE_SORT_TITLE:
		return sort
	}
	return notesv1.NoteSort_NOTE_SORT_UPDATED
}

type NoteCursor struct {
	Sort  notesv1.NoteSort
	Value string
	ID    int64
}

type NoteKey struct {
	ID        int64
	Title     string
	CreatedAt time.Time
	UpdatedAt time.Time
}

func NoteCursorAfter(sort notesv1.NoteSort, last NoteKey) NoteCursor {
	normalized := NormalizeSort(sort)
	var value string
	switch normalized {
	case notesv1.NoteSort_NOTE_SORT_CREATED:
		value = javaInstantString(last.CreatedAt)
	case notesv1.NoteSort_NOTE_SORT_TITLE:
		value = last.Title
	default:
		value = javaInstantString(last.UpdatedAt)
	}
	return NoteCursor{Sort: normalized, Value: value, ID: last.ID}
}

func (c NoteCursor) Encode() string {
	raw := strconv.Itoa(int(c.Sort)) + ":" + strconv.FormatInt(c.ID, 10) + ":" + javaBase64URLEncode([]byte(c.Value))
	return javaBase64URLEncode([]byte(raw))
}

func (c NoteCursor) At() (time.Time, error) {
	if c.Sort == notesv1.NoteSort_NOTE_SORT_TITLE {
		return time.Time{}, ErrNoteCursor
	}
	at, err := javaParseInstant(c.Value)
	if err != nil {
		return time.Time{}, ErrNoteCursor
	}
	return at, nil
}

func DecodeNoteCursor(token string, requested notesv1.NoteSort) (NoteCursor, error) {
	decoded, err := javaBase64URLDecode(token)
	if err != nil {
		return NoteCursor{}, ErrNoteCursor
	}
	parts := strings.SplitN(javaUTF8(decoded), ":", 3)
	if len(parts) != 3 {
		return NoteCursor{}, ErrNoteCursor
	}
	number, err := javaParseInt(parts[0])
	if err != nil {
		return NoteCursor{}, ErrNoteCursor
	}
	sort := notesv1.NoteSort(number)
	if _, known := notesv1.NoteSort_name[number]; !known || sort != NormalizeSort(requested) {
		return NoteCursor{}, ErrNoteCursor
	}
	value, err := javaBase64URLDecode(parts[2])
	if err != nil {
		return NoteCursor{}, ErrNoteCursor
	}
	id, err := javaParseLong(parts[1], 10)
	if err != nil {
		return NoteCursor{}, ErrNoteCursor
	}
	cursor := NoteCursor{Sort: sort, Value: javaUTF8(value), ID: id}
	if sort != notesv1.NoteSort_NOTE_SORT_TITLE {
		if _, err := cursor.At(); err != nil {
			return NoteCursor{}, ErrNoteCursor
		}
	}
	return cursor, nil
}

type ChangeCursor struct {
	FamilyID   uuid.UUID
	UserID     uuid.UUID
	After      int64
	CaughtUp   int64
	CaughtUpAt time.Time
}

func StartChangeCursor(familyID, userID uuid.UUID, latest int64, now time.Time) ChangeCursor {
	return ChangeCursor{FamilyID: familyID, UserID: userID, After: 0, CaughtUp: latest, CaughtUpAt: now}
}

func (c ChangeCursor) Encode() string {
	raw := strings.Join([]string{
		c.FamilyID.String(), c.UserID.String(), strconv.FormatInt(c.After, 10),
		strconv.FormatInt(c.CaughtUp, 10), strconv.FormatInt(c.CaughtUpAt.Unix(), 10),
	}, "|")
	return javaBase64URLEncode([]byte(raw))
}

func DecodeChangeCursor(token string) (ChangeCursor, error) {
	decoded, err := javaBase64URLDecode(token)
	if err != nil {
		return ChangeCursor{}, ErrChangeCursor
	}
	parts := strings.Split(javaUTF8(decoded), "|")
	if len(parts) != 5 {
		return ChangeCursor{}, ErrChangeCursor
	}
	family, err := javaUUID(parts[0])
	if err != nil {
		return ChangeCursor{}, ErrChangeCursor
	}
	user, err := javaUUID(parts[1])
	if err != nil {
		return ChangeCursor{}, ErrChangeCursor
	}
	var numbers [3]int64
	for i := range numbers {
		n, err := javaParseLong(parts[2+i], 10)
		if err != nil {
			return ChangeCursor{}, ErrChangeCursor
		}
		numbers[i] = n
	}
	if numbers[2] < minInstantSeconds || numbers[2] > maxInstantSeconds {
		return ChangeCursor{}, ErrChangeCursor
	}
	return ChangeCursor{
		FamilyID: family, UserID: user, After: numbers[0], CaughtUp: numbers[1],
		CaughtUpAt: time.Unix(numbers[2], 0).UTC(),
	}, nil
}
