package convert

import (
	"strconv"

	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
)

type Access struct {
	CanEdit bool
	Shared  bool
	Shares  []db.Share
}

func Note(note db.Note, access Access, starred bool) *notesv1.Note {
	blocks := DecodeBlocks(text(note.Blocks), text(note.Content))
	out := &notesv1.Note{
		Id:                 strconv.FormatInt(note.ID, 10),
		FamilyId:           pgconv.UUIDString(note.FamilyID),
		OwnerUserId:        pgconv.UUIDString(note.OwnerUserID),
		Title:              note.Title,
		TitleRevision:      note.TitleRevision,
		LastEditedByUserId: pgconv.UUIDString(note.LastEditedByUserID),
		Blocks:             blocks,
		Starred:            starred,
		Archived:           note.Archived,
		Version:            note.Version,
		Preview:            PreviewBlocks(blocks),
		TaskTotal:          TaskTotal(blocks),
		TaskDone:           TaskDone(blocks),
		CanEdit:            access.CanEdit && !note.DeletedAt.Valid,
		Shared:             access.Shared,
		DeletedAt:          timestamp(note.DeletedAt),
		CreatedAt:          timestamp(note.CreatedAt),
		UpdatedAt:          timestamp(note.UpdatedAt),
	}
	for _, share := range access.Shares {
		out.Shares = append(out.Shares, Share(share))
	}
	if note.GroupID != nil {
		out.NotebookId = strconv.FormatInt(*note.GroupID, 10)
	}
	return out
}

func NoteVersion(version db.NoteVersion, withBlocks bool) *notesv1.NoteVersion {
	blocks := DecodeBlocks(version.Blocks, "")
	out := &notesv1.NoteVersion{
		Id:           strconv.FormatInt(version.ID, 10),
		NoteId:       strconv.FormatInt(version.NoteID, 10),
		AuthorUserId: pgconv.UUIDString(version.AuthorUserID),
		Title:        version.Title,
		Preview:      PreviewBlocks(blocks),
		CreatedAt:    timestamp(version.CreatedAt),
	}
	if withBlocks {
		out.Blocks = blocks
	}
	return out
}

func Notebook(group db.Group, noteCount int64) *notesv1.Notebook {
	return &notesv1.Notebook{
		Id:          strconv.FormatInt(group.ID, 10),
		FamilyId:    pgconv.UUIDString(group.FamilyID),
		OwnerUserId: pgconv.UUIDString(group.OwnerUserID),
		Name:        group.Title,
		Archived:    false,
		NoteCount:   int32(noteCount),
		CreatedAt:   timestamp(group.CreatedAt),
		UpdatedAt:   timestamp(group.UpdatedAt),
	}
}

func Share(share db.Share) *notesv1.Share {
	subject := notesv1.ShareSubject(share.Subject)
	if _, known := notesv1.ShareSubject_name[int32(share.Subject)]; !known {
		subject = notesv1.ShareSubject_SHARE_SUBJECT_UNSPECIFIED
	}
	permission := notesv1.SharePermission(share.Permission)
	if _, known := notesv1.SharePermission_name[int32(share.Permission)]; !known {
		permission = notesv1.SharePermission_SHARE_PERMISSION_UNSPECIFIED
	}
	return &notesv1.Share{
		Id:              strconv.FormatInt(share.ID, 10),
		Subject:         subject,
		MemberUserId:    pgconv.UUIDString(share.MemberUserID),
		Permission:      permission,
		GrantedByUserId: pgconv.UUIDString(share.GrantedByUserID),
		CreatedAt:       timestamp(share.CreatedAt),
	}
}

func Comment(comment db.NoteComment) *notesv1.Comment {
	return &notesv1.Comment{
		Id:           strconv.FormatInt(comment.ID, 10),
		NoteId:       strconv.FormatInt(comment.NoteID, 10),
		AuthorUserId: pgconv.UUIDString(comment.AuthorUserID),
		Body:         comment.Body,
		Resolved:     comment.Resolved,
		CreatedAt:    timestamp(comment.CreatedAt),
	}
}

func Activity(activity db.NoteActivity) *notesv1.Activity {
	kind := notesv1.ActivityKind(activity.Kind)
	if _, known := notesv1.ActivityKind_name[int32(activity.Kind)]; !known {
		kind = notesv1.ActivityKind_ACTIVITY_KIND_UNSPECIFIED
	}
	return &notesv1.Activity{
		Id:          strconv.FormatInt(activity.ID, 10),
		NoteId:      strconv.FormatInt(activity.NoteID, 10),
		ActorUserId: pgconv.UUIDString(activity.ActorUserID),
		Kind:        kind,
		Detail:      activity.Detail,
		CreatedAt:   timestamp(activity.CreatedAt),
	}
}

func Attachment(attachment db.NoteAttachment) *notesv1.Attachment {
	noteID := "null"
	if attachment.NoteID != nil {
		noteID = strconv.FormatInt(*attachment.NoteID, 10)
	}
	return &notesv1.Attachment{
		Id:               strconv.FormatInt(attachment.ID, 10),
		NoteId:           noteID,
		FileName:         attachment.FileName,
		ContentType:      attachment.ContentType,
		SizeBytes:        attachment.SizeBytes,
		UploadedByUserId: pgconv.UUIDString(attachment.UploadedByUserID),
		CreatedAt:        timestamp(attachment.CreatedAt),
	}
}

func timestamp(t pgtype.Timestamptz) *timestamppb.Timestamp {
	if !t.Valid {
		return nil
	}
	return &timestamppb.Timestamp{Seconds: t.Time.Unix(), Nanos: int32(t.Time.Nanosecond())}
}

func text(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
