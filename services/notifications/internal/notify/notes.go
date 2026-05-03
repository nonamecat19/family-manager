package notify

import (
	"context"
	"strings"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notifications/internal/i18n"
	"github.com/nnc/family-manager/services/notifications/internal/topics"
)

const familyAudience = "family"

func (n *Notifier) noteShared(ctx context.Context, ev *notesv1.NoteSharedEvent) *notice {
	familyID, sharer, ok := uuids(ev.GetFamilyId(), ev.GetSharedByUserId())
	ok = ok && familyID.Valid && sharer.Valid
	if !ok {
		n.log.ErrorContext(ctx, "note shared: ids are not uuids")
		return nil
	}

	nt := &notice{
		topic:    topics.NotesNoteShared,
		data:     map[string]string{"family_id": ev.GetFamilyId()},
		familyID: pgconv.UUIDString(familyID),
		except:   pgconv.UUIDString(sharer),
	}

	audience := familyAudience
	switch ev.GetSubject() {
	case notesv1.ShareSubject_SHARE_SUBJECT_FAMILY:
	case notesv1.ShareSubject_SHARE_SUBJECT_MEMBER:
		member, err := pgconv.UUID(ev.GetMemberUserId())
		if err != nil || !member.Valid {
			n.log.ErrorContext(ctx, "note shared: member is not a uuid")
			return nil
		}
		audience = pgconv.UUIDString(member)
		if audience == nt.except {
			return nil
		}
		nt.userIDs = []string{audience}
	default:
		n.log.ErrorContext(ctx, "note shared: unknown subject")
		return nil
	}

	var kind, id string
	var title, body i18n.Key
	switch {
	case ev.GetNoteId() != "":
		kind, id, title, body = "note_id", ev.GetNoteId(), i18n.NoteSharedTitle, i18n.NoteSharedBody
		if audience == familyAudience {
			body = i18n.NoteSharedFamilyBody
		}
	case ev.GetNotebookId() != "":
		kind, id, title, body = "notebook_id", ev.GetNotebookId(), i18n.NotebookSharedTitle, i18n.NotebookSharedBody
		if audience == familyAudience {
			body = i18n.NotebookSharedFamilyBody
		}
	default:
		n.log.ErrorContext(ctx, "note shared: neither a note nor a notebook")
		return nil
	}

	nt.data[kind] = id
	nt.text = plain(title, body)
	nt.burst = &burst{
		key: strings.Join([]string{nt.familyID, nt.except, audience, kind}, "|"),
		at:  ev.GetOccurredAt().AsTime(),
	}
	return nt
}

func (n *Notifier) commentAdded(ctx context.Context, ev *notesv1.CommentAddedEvent) *notice {
	familyID, author, ok := uuids(ev.GetFamilyId(), ev.GetAuthorUserId())
	if !ok || !familyID.Valid || !author.Valid || ev.GetNoteId() == "" {
		n.log.ErrorContext(ctx, "comment added: ids are missing or malformed")
		return nil
	}
	owner, err := pgconv.UUID(ev.GetNoteOwnerUserId())
	if err != nil || !owner.Valid || owner == author {
		return nil
	}

	family, recipient := pgconv.UUIDString(familyID), pgconv.UUIDString(owner)
	return &notice{
		topic: topics.NotesCommentAdded,
		text:  plain(i18n.CommentAddedTitle, i18n.CommentAddedBody),
		data: map[string]string{
			"family_id": ev.GetFamilyId(), "note_id": ev.GetNoteId(), "comment_id": ev.GetCommentId(),
		},
		familyID: family,
		userIDs:  []string{recipient},
		except:   pgconv.UUIDString(author),
		burst: &burst{
			key: strings.Join([]string{family, recipient, ev.GetNoteId()}, "|"),
			at:  ev.GetOccurredAt().AsTime(),
		},
	}
}
