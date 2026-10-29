package outbox

import (
	"context"
	"fmt"
	"strconv"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
)

const (
	SubjectNoteShared   = events.SubjectNotesNoteShared
	SubjectCommentAdded = events.SubjectNotesCommentAdded
	Domain              = "notes"

	shareSubjectFamily = 2
)

type Inserter interface {
	InsertNoteEvent(ctx context.Context, arg db.InsertNoteEventParams) error
}

func Shared(ctx context.Context, q Inserter, share db.Share, now time.Time) error {
	return add(ctx, q, SubjectNoteShared, SharedEvent(share, now))
}

func Commented(ctx context.Context, q Inserter, note db.Note, commentID int64, author pgtype.UUID,
	now time.Time) error {
	return add(ctx, q, SubjectCommentAdded, CommentEvent(note, commentID, author, now))
}

func SharedEvent(share db.Share, now time.Time) *notesv1.NoteSharedEvent {
	subject := notesv1.ShareSubject_SHARE_SUBJECT_MEMBER
	if share.Subject == shareSubjectFamily {
		subject = notesv1.ShareSubject_SHARE_SUBJECT_FAMILY
	}
	event := &notesv1.NoteSharedEvent{
		FamilyId:       pgconv.UUIDString(share.FamilyID),
		ShareId:        strconv.FormatInt(share.ID, 10),
		Subject:        subject,
		SharedByUserId: pgconv.UUIDString(share.GrantedByUserID),
		OccurredAt:     occurredAt(now),
	}
	if share.NoteID != nil {
		event.NoteId = strconv.FormatInt(*share.NoteID, 10)
	}
	if share.NotebookID != nil {
		event.NotebookId = strconv.FormatInt(*share.NotebookID, 10)
	}
	if share.MemberUserID.Valid {
		event.MemberUserId = pgconv.UUIDString(share.MemberUserID)
	}
	return event
}

func CommentEvent(note db.Note, commentID int64, author pgtype.UUID, now time.Time) *notesv1.CommentAddedEvent {
	event := &notesv1.CommentAddedEvent{
		FamilyId:     pgconv.UUIDString(note.FamilyID),
		NoteId:       strconv.FormatInt(note.ID, 10),
		CommentId:    strconv.FormatInt(commentID, 10),
		AuthorUserId: pgconv.UUIDString(author),
		OccurredAt:   occurredAt(now),
	}
	if note.OwnerUserID.Valid {
		event.NoteOwnerUserId = pgconv.UUIDString(note.OwnerUserID)
	}
	return event
}

func occurredAt(now time.Time) *timestamppb.Timestamp {
	now = now.Truncate(time.Microsecond)
	return &timestamppb.Timestamp{Seconds: now.Unix(), Nanos: int32(now.Nanosecond())}
}

func add(ctx context.Context, q Inserter, subject events.Subject, event proto.Message) error {
	payload, err := proto.Marshal(event)
	if err != nil {
		return fmt.Errorf("notes outbox: marshal %s: %w", subject, err)
	}
	id := uuid.New()
	if err := q.InsertNoteEvent(ctx, db.InsertNoteEventParams{
		ID: pgtype.UUID{Bytes: id, Valid: true}, Subject: string(subject), Payload: payload,
	}); err != nil {
		return fmt.Errorf("notes outbox: insert %s: %w", subject, err)
	}
	return nil
}
