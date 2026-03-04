import { useActivity, useAddNoteComment, useNoteComments, useResolveComment } from "@fm/api";
import { ActivityKind, SharePermission, ShareSubject, type Activity, type Block, type Note } from "@fm/sdk/notes/v1/notes_pb";
import type { CommentComposer, CommentLabels, CommentView, NoteDetailsPanelProps } from "@fm/ui/notes";

import { outline } from "../editor/blocks.ts";
import { onceSaved } from "../editor/leaving.ts";
import { useDates, useI18n, type Translate } from "../i18n/index.ts";
import { useDraft } from "../offline/index.ts";
import { firstName } from "../shell/context.ts";

export interface NoteComments {
  comments: CommentView[];
  labels: CommentLabels;
  composer: CommentComposer;
  onResolve: (commentId: string, resolved: boolean) => void;
  clearDraft: () => void;
}

export function useComments(noteId: string, shown: boolean, nameOf: (id: string) => string, onSent?: () => void): NoteComments {
  const { t } = useI18n();
  const { relative } = useDates();
  const comments = useNoteComments(shown ? noteId : "", true);
  const add = useAddNoteComment();
  const resolve = useResolveComment();
  const { text: body, setText: setBody, clear } = useDraft(`comment-${noteId}`);
  const failed = add.isError && add.variables.noteId === noteId;

  const submit = () => {
    const text = body.trim();
    if (text === "" || add.isPending) return;
    void onceSaved(
      () => add.mutateAsync({ noteId, body: text }),
      () => {
        clear(text);
        onSent?.();
      },
      () => undefined,
    );
  };

  return {
    comments: (comments.data ?? []).map((comment) => {
      const author = nameOf(comment.authorUserId);
      return { id: comment.id, author, authorLabel: firstName(author), when: relative(comment.createdAt), body: comment.body, resolved: comment.resolved };
    }),
    labels: {
      add: t("note.addComment"),
      placeholder: t("note.commentPlaceholder"),
      resolve: t("note.resolve"),
      resolved: t("note.resolved"),
      cancel: t("common.cancel"),
    },
    composer: {
      value: body,
      onChange: setBody,
      onSubmit: submit,
      busy: add.isPending,
      failure: failed ? t("note.commentFailed") : undefined,
    },
    onResolve: (commentId, resolved) => resolve.mutate({ commentId, resolved }),
    clearDraft: () => setBody(""),
  };
}

function sentenceFor(entry: Activity, nameOf: (id: string) => string, t: Translate): string {
  const who = firstName(nameOf(entry.actorUserId)) || t("activity.someone");
  switch (entry.kind) {
    case ActivityKind.CREATED:
      return t("activity.created", { who });
    case ActivityKind.EDITED:
      return t("activity.edited", { who });
    case ActivityKind.TASK_CHECKED:
      return entry.detail ? t("activity.taskChecked", { who, what: entry.detail }) : t("activity.taskCheckedUnnamed", { who });
    case ActivityKind.TASK_UNCHECKED:
      return entry.detail ? t("activity.taskUnchecked", { who, what: entry.detail }) : t("activity.taskUncheckedUnnamed", { who });
    case ActivityKind.COMMENTED:
      return t("activity.commented", { who });
    case ActivityKind.SHARED:
      return entry.detail ? t("activity.shared", { who, what: entry.detail }) : t("activity.sharedUnnamed", { who });
    default:
      return t("activity.unknown", { who });
  }
}

export function useNoteDetails(
  shown: boolean,
  note: Note | null,
  blocks: readonly Block[],
  nameOf: (id: string) => string,
  onShare: () => void,
  onVersions: () => void,
): NoteDetailsPanelProps | null {
  const { t } = useI18n();
  const { relative } = useDates();
  const activity = useActivity(shown && note ? note.id : "", 12);
  if (!note) return null;
  return {
    outlineTitle: t("note.inThisNote"),
    outline: outline([...blocks]),
    activityTitle: t("note.activity"),
    activity: (activity.data ?? []).map((entry) => ({
      id: entry.id,
      actor: nameOf(entry.actorUserId),
      text: `${sentenceFor(entry, nameOf, t)} · ${relative(entry.createdAt)}`,
    })),
    activityEmpty: t("activity.empty"),
    sharedTitle: t("note.sharedWith"),
    people: [
      { id: `owner-${note.ownerUserId}`, name: nameOf(note.ownerUserId), role: t("note.owner") },
      ...note.shares.map((share) => ({
        id: share.id,
        name: share.subject === ShareSubject.FAMILY ? t("share.wholeFamily") : nameOf(share.memberUserId),
        role: share.permission === SharePermission.EDIT ? t("note.canEdit") : t("note.canView"),
        family: share.subject === ShareSubject.FAMILY,
      })),
    ],
    shareLabel: t("note.share"),
    onShare,
    versionsLabel: note.canEdit ? t("pane.versions") : undefined,
    onVersions: note.canEdit ? onVersions : undefined,
  };
}

export function shareNamesOf(note: Note, nameOf: (id: string) => string): string[] {
  const names = [nameOf(note.ownerUserId)];
  for (const share of note.shares) {
    if (share.subject === ShareSubject.FAMILY) continue;
    const name = nameOf(share.memberUserId);
    if (name !== "" && !names.includes(name)) names.push(name);
  }
  return names.filter((name) => name !== "");
}
