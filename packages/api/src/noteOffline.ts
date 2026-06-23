import { create } from "@bufbuild/protobuf";
import { Code, ConnectError } from "@connectrpc/connect";
import { NoteSchema, NoteSort, type Note, type Notebook } from "@fm/sdk/notes/v1/notes_pb";

import { blocksToPlainText, countTasks } from "./noteBlocks.ts";
import type { PendingEdit } from "./noteJournal.ts";

export interface ReplicaChanges {
  notes: Note[];
  notebooks: Notebook[];
  removedNoteIds: string[];
  removedNotebookIds: string[];
  from: string;
  cursor: string;
  reset: boolean;
}

export interface NoteReplica {
  notes: () => Promise<Note[]>;
  note: (id: string) => Promise<Note | null>;
  notebooks: () => Promise<Notebook[]>;
  cursor: () => Promise<string>;
  apply: (changes: ReplicaChanges) => Promise<void>;
  put: (note: Note) => Promise<void>;
  forget: (noteId: string) => Promise<void>;
}

export interface NoteScope {
  userId: string;
  familyId: string;
}

export function scopedToken(
  getAccessToken: () => Promise<string | null>,
  claimsOf: (token: string) => { userId: string; familyId: string } | null,
  scope: NoteScope,
): () => Promise<string> {
  return async () => {
    const token = await getAccessToken();
    const claims = token ? claimsOf(token) : null;
    if (!token || !claims || claims.userId !== scope.userId || claims.familyId !== scope.familyId) {
      throw new ConnectError("the session does not match this note", Code.Unauthenticated);
    }
    return token;
  };
}

function codeOf(error: unknown): Code | undefined {
  return (error as { code?: Code } | null)?.code;
}

export function isAccessRefusal(error: unknown): boolean {
  const code = codeOf(error);
  return code === Code.NotFound || code === Code.PermissionDenied || code === Code.FailedPrecondition;
}

export function isUnreachable(error: unknown): boolean {
  const code = codeOf(error);
  return (
    code === Code.Unavailable ||
    code === Code.Unknown ||
    code === Code.DeadlineExceeded ||
    code === Code.Canceled ||
    code === Code.Unauthenticated
  );
}

export function isNoteRefusal(error: unknown): boolean {
  const code = codeOf(error);
  return code === Code.NotFound || code === Code.PermissionDenied;
}

export interface ShownNote<T> {
  id: string;
  note: T | null;
  refused: boolean;
}

export function showNote<T>(
  id: string,
  network: { data: T | null | undefined; error: unknown; isPending: boolean },
  stored: T | undefined,
  unsent: T | undefined,
  last: ShownNote<T> | null,
): { data: T | null | undefined; isPending: boolean; shown: ShownNote<T> } {
  const before = last?.id === id ? last : null;
  const refused = isAccessRefusal(network.error) || (network.isPending && before?.refused === true);
  if (refused) {
    const data = network.data === undefined ? unsent : network.data;
    return { data, isPending: false, shown: { id, note: null, refused } };
  }
  const found = network.data === undefined ? stored : network.data;
  const data = found === undefined && network.isPending ? (before?.note ?? undefined) : found;
  return { data, isPending: network.isPending && data === undefined, shown: { id, note: data ?? null, refused } };
}

export interface ChangePage {
  notes: Note[];
  notebooks: Notebook[];
  removedNoteIds: string[];
  removedNotebookIds: string[];
  nextCursor: string;
  hasMore: boolean;
}

export async function syncReplica(
  list: (cursor: string) => Promise<ChangePage>,
  replica: Pick<NoteReplica, "cursor" | "apply">,
): Promise<void> {
  let cursor = await replica.cursor();
  let from = cursor;
  let reset = false;
  for (;;) {
    let page: ChangePage;
    try {
      page = await list(cursor);
    } catch (error) {
      const code = codeOf(error);
      if (cursor === "" || (code !== Code.FailedPrecondition && code !== Code.InvalidArgument)) throw error;
      cursor = "";
      reset = true;
      continue;
    }
    await replica.apply({
      notes: page.notes,
      notebooks: page.notebooks,
      removedNoteIds: page.removedNoteIds,
      removedNotebookIds: page.removedNotebookIds,
      from,
      cursor: page.nextCursor,
      reset,
    });
    reset = false;
    if (!page.hasMore || page.nextCursor === cursor) return;
    cursor = page.nextCursor;
    from = cursor;
  }
}

export interface ReplicaFilters {
  notebookId?: string;
  starredOnly?: boolean;
  includeArchived?: boolean;
  sharedOnly?: boolean;
  archivedOnly?: boolean;
  sort?: NoteSort;
}

const seconds = (at: Note["updatedAt"]) => Number(at?.seconds ?? 0n);

export function filterReplicaNotes(notes: readonly Note[], filters: ReplicaFilters, userId: string): Note[] {
  const found = notes.filter(
    (note) =>
      !note.deletedAt &&
      (filters.archivedOnly ? note.archived : filters.includeArchived || !note.archived) &&
      (!filters.notebookId || note.notebookId === filters.notebookId) &&
      (!filters.starredOnly || note.starred) &&
      (!filters.sharedOnly || note.ownerUserId !== userId),
  );
  if (filters.sort === NoteSort.TITLE) return found.sort((left, right) => left.title.localeCompare(right.title));
  const at = filters.sort === NoteSort.CREATED ? "createdAt" : "updatedAt";
  return found.sort((left, right) => seconds(right[at]) - seconds(left[at]));
}

export function withPendingEdit(note: Note, edit: PendingEdit | undefined): Note {
  if (!edit) return note;
  const counts = countTasks(edit.draft.blocks);
  return {
    ...note,
    title: edit.draft.title,
    blocks: edit.draft.blocks,
    preview: blocksToPlainText(edit.draft.blocks).slice(0, 140),
    taskTotal: counts.total,
    taskDone: counts.done,
  };
}

export function noteFromEdit(edit: PendingEdit, familyId: string): Note {
  return create(NoteSchema, {
    id: edit.noteId,
    familyId,
    version: edit.version,
    title: edit.base.title,
    titleRevision: edit.base.titleRevision,
    blocks: edit.base.blocks,
    canEdit: true,
  });
}
