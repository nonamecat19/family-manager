import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { Code } from "@connectrpc/connect";
import type {
  Activity,
  Attachment,
  Block,
  Comment,
  Note,
  NoteSort,
  NoteVersion,
  SearchFacet,
  Share,
  SharePermission,
  ShareSubject,
} from "@fm/sdk/notes/v1/notes_pb";

import { blocksToPlainText, countTasks } from "./noteBlocks.ts";
import { flattenNotePages, patchNoteList, type NoteListData } from "./noteLists.ts";
import type { PendingEdit } from "./noteJournal.ts";
import {
  acceptNotes,
  changeNote,
  closeNotes,
  fetchNote,
  fetchOfNote,
  isNoteHidden,
  openNotes,
  refuseNotes,
  syncNotes,
  viewNote,
  withoutNotes,
} from "./noteAccess.ts";
import { createdNote } from "./noteOps.ts";
import { filterReplicaNotes, isAccessRefusal, noteFromEdit, withPendingEdit } from "./noteOffline.ts";
import { NoteSync, acquireNoteSync, peekNoteSync, pendingNoteSyncs, releaseNoteSync } from "./noteSync.ts";
import { useNoteHost, type NoteHost } from "./provider.tsx";
import { queryKeys } from "./queryKeys.ts";
import { newRequestId } from "./requestId.ts";


export {
  blocksToPlainText,
  countTasks,
  type BlockLike,
  type TaskCounts,
} from "./noteBlocks.ts";

const FACET_ALL: SearchFacet = 1;
const REPLICA_SYNC_MS = 30_000;
const REPLICA_KEY = [...queryKeys.notes, "replica"] as const;

function useReplicaQuery<T>(key: readonly unknown[], read: (host: NoteHost) => Promise<T>) {
  const host = useNoteHost();
  return useQuery({
    queryKey: [...REPLICA_KEY, host.scope, ...key],
    queryFn: () => read(host),
    enabled: host.replica !== undefined,
    networkMode: "always",
    staleTime: 0,
    retry: false,
  });
}

function useWatchedHost(): NoteHost {
  const host = useNoteHost();
  useSyncExternalStore(host.access.subscribe, host.access.version, host.access.version);
  return host;
}

function useOfNote<T>(noteId: string, queryKey: readonly unknown[], enabled: boolean, empty: T, read: () => Promise<T>) {
  const host = useWatchedHost();
  const hidden = host.access.closed || (noteId !== "" && isNoteHidden(host, noteId));
  const query = useQuery({
    queryKey,
    queryFn: () => fetchOfNote(host, noteId, queryKey, empty, read),
    enabled: enabled && !hidden,
  });
  return { ...query, data: hidden ? undefined : query.data };
}

async function admitted<T extends { notes: Note[] }>(host: NoteHost, read: () => Promise<T>): Promise<T> {
  const startedAt = host.access.begin();
  const response = await read();
  return { ...response, notes: acceptNotes(host, response.notes, startedAt) };
}

function pendingEditOf(host: NoteHost, noteId: string): PendingEdit | undefined {
  return host.journal?.restore(noteId);
}


export function useNotebooks(includeArchived = false, locale: string | null = "") {
  const host = useWatchedHost();
  const notes = host.notes;
  const network = useQuery({
    queryKey: queryKeys.notebooks(includeArchived),
    queryFn: async () => (await notes.listNotebooks({ includeArchived, locale: locale ?? "" })).notebooks,
    enabled: locale !== null,
  });
  const local = useReplicaQuery(["notebooks", includeArchived], async (host) =>
    (await host.replica!.notebooks()).filter((notebook) => includeArchived || !notebook.archived),
  );
  const fallback = isAccessRefusal(network.error) ? undefined : local.data;
  return { ...network, data: host.access.closed ? undefined : (network.data ?? fallback) };
}

export function useCreateNotebook() {
  const notes = useNoteHost().notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { name: string; parentId?: string }) => {
      const res = await notes.createNotebook({ name: input.name, parentId: input.parentId ?? "" });
      return res.notebook;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export interface UpdateNotebookInput {
  notebookId: string;
  name: string;
  parentId?: string;
  archived?: boolean;
}

export function useUpdateNotebook() {
  const notes = useNoteHost().notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: UpdateNotebookInput) => {
      const res = await notes.updateNotebook({
        notebookId: input.notebookId,
        name: input.name,
        parentId: input.parentId ?? "",
        archived: input.archived ?? false,
      });
      return res.notebook;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function useDeleteNotebook() {
  const notes = useNoteHost().notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (notebookId: string) => notes.deleteNotebook({ notebookId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}


export interface NoteListFilters {
  notebookId?: string;
  starredOnly?: boolean;
  includeArchived?: boolean;
  sharedOnly?: boolean;
  archivedOnly?: boolean;
  inboxOnly?: boolean;
  sort?: NoteSort;
  pageSize?: number;
}

const NOTE_LISTS = { queryKey: [...queryKeys.notes, "list"] } as const;

export function useNotes(filters: NoteListFilters = {}, opts: { enabled?: boolean } = {}) {
  const host = useWatchedHost();
  const enabled = opts.enabled ?? true;
  const network = useInfiniteQuery({
    queryKey: [...queryKeys.notesList(filters), "pages"] as const,
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      admitted(host, () => host.notes.listNotes({
        notebookId: filters.notebookId ?? "",
        starredOnly: filters.starredOnly ?? false,
        includeArchived: filters.includeArchived ?? false,
        archivedOnly: filters.archivedOnly ?? false,
        sharedOnly: filters.sharedOnly ?? false,
        inboxOnly: filters.inboxOnly ?? false,
        sort: filters.sort,
        pageSize: filters.pageSize ?? 0,
        pageToken: pageParam,
      })),
    getNextPageParam: (page) => page.nextPageToken || undefined,
    select: flattenNotePages,
    enabled,
  });
  const local = useReplicaQuery(["list", filters], async (current) =>
    filterReplicaNotes(await current.replica!.notes(), filters, current.userId),
  );
  const fallback = !enabled || isAccessRefusal(network.error) ? undefined : local.data;
  const found = network.data ?? fallback;
  return {
    ...network,
    data: found
      ?.filter((note) => !isNoteHidden(host, note.id))
      .map((note) => withPendingEdit(note, pendingEditOf(host, note.id))),
    isPending: network.isPending && found === undefined,
  };
}

export function useNote(id: string, opts: { pollMs?: number } = {}) {
  const host = useWatchedHost();
  const network = useQuery({
    queryKey: queryKeys.note(id),
    queryFn: () => fetchNote(host, id, async () => (await host.notes.getNote({ noteId: id })).note),
    enabled: id !== "",
    refetchInterval: opts.pollMs ?? false,
  });
  const local = useReplicaQuery(["note", id], (current) => current.replica!.note(id));
  const unsent = peekNoteSync<NoteSync<Note>>(host, id)?.unsent() ?? pendingEditOf(host, id) ?? null;
  const view = viewNote({
    hidden: isNoteHidden(host, id),
    network,
    recalled: host.access.recall(id),
    stored: local.data,
    reading: host.replica !== undefined && local.isPending,
    unsent: unsent !== null,
  });
  return { ...network, ...view, unsent };
}

function makeNoteSync(host: NoteHost, initial: Note, key = initial.id): NoteSync<Note> {
  const noteId = initial.id;
  const journal = host.journal;
  const prefix = newRequestId();
  let issued = 0;
  return new NoteSync<Note>(initial, {
    noteId,
    restored: journal?.restore(key),
    store: journal ? (edit) => journal.save(key, edit) : undefined,
    send: async (ops) => {
      const startedAt = host.access.begin();
      try {
        const response = await host.notes.applyNoteOps({ noteId, ops });
        if (response.note) acceptNotes(host, [response.note], startedAt);
        return response;
      } catch (error) {
        if ((error as { code?: Code }).code === Code.NotFound) await refuseNotes(host, [noteId]);
        throw error;
      }
    },
    nextId: () => `${prefix}-${++issued}`,
    onSaved: (saved) => {
      if (host.access.has(noteId)) return;
      host.access.remember(saved);
      void host.replica?.put(saved).catch((error: unknown) => console.warn("[notes] local copy not updated", error));
      const qc = host.client;
      if (!qc) return;
      void qc.cancelQueries({ queryKey: queryKeys.note(noteId) });
      qc.setQueryData(queryKeys.note(noteId), saved);
      void qc.invalidateQueries({
        queryKey: queryKeys.notes,
        predicate: (query) => !query.queryKey.includes("detail"),
      });
    },
  });
}

function sendPendingEdits(host: NoteHost): Promise<unknown> {
  const sends: Promise<void>[] = [];
  for (const { key, edit } of host.journal?.entries() ?? []) {
    if (edit.rejected) continue;
    const sync = acquireNoteSync(host, key, () => makeNoteSync(host, noteFromEdit(edit, host.familyId), key));
    sends.push(sync.flush());
    releaseNoteSync(host, key);
  }
  return Promise.allSettled(sends);
}

export function useNoteOfflineSync(online: boolean, locale = "") {
  const host = useNoteHost();
  const qc = useQueryClient();

  useEffect(() => {
    if (!online) return;
    let running = false;
    const run = async () => {
      if (running) return;
      running = true;
      try {
        await host.journal?.adopt?.().catch((error: unknown) => console.warn("[notes] held text not picked up", error));
        await sendPendingEdits(host);
        if (!host.replica) return;
        await syncNotes(host, (cursor) => host.notes.listNoteChanges({ cursor, locale }));
        await qc.invalidateQueries({ queryKey: REPLICA_KEY });
      } catch (error) {
        console.warn("[notes] sync did not finish", error);
      } finally {
        running = false;
      }
    };
    void run();
    const timer = setInterval(() => void run(), REPLICA_SYNC_MS);
    return () => clearInterval(timer);
  }, [online, host, qc, locale]);
}

export function useUnsentNoteEdits() {
  const host = useNoteHost();
  const send = useCallback(() => sendPendingEdits(host), [host]);
  const unsentIds = useCallback(
    () => [...new Set([...(host.journal?.entries() ?? []).map((entry) => entry.key), ...pendingNoteSyncs(host)])],
    [host],
  );
  const discard = useCallback(
    async (key: string) => {
      const sync = peekNoteSync<NoteSync<Note>>(host, key);
      sync?.revert();
      await sync?.stored();
      await host.journal?.save(key, null);
    },
    [host],
  );
  return { send, unsentIds, discard };
}

export function useNotesOpen() {
  const host = useWatchedHost();
  const setOpen = useCallback((open: boolean) => (open ? openNotes(host) : closeNotes(host)), [host]);
  return { closed: host.access.closed, setOpen };
}

export function useNoteAccessChanges(): number {
  return useWatchedHost().access.version();
}

export function useOnNotesRefused(listener: (ids: readonly string[]) => void): void {
  const { access } = useNoteHost();
  useEffect(() => access.onRefused(listener), [access, listener]);
}

export function useScopedNotesClient() {
  return useNoteHost().notes;
}

export function useNoteSync(note: Note | null | undefined): NoteSync<Note> | null {
  const host = useNoteHost();
  const [session, setSession] = useState<NoteSync<Note> | null>(null);
  const first = useRef(note);
  first.current = note;
  const noteId = note?.id ?? "";

  useEffect(() => {
    const initial = first.current;
    if (noteId === "" || !initial) return;
    const sync = acquireNoteSync(host, noteId, () => makeNoteSync(host, initial));
    setSession(sync);
    return () => {
      setSession(null);
      releaseNoteSync(host, noteId);
    };
  }, [noteId, host]);

  useEffect(() => {
    if (session && note && note.id === noteId) session.receive(note);
  }, [session, note, noteId]);

  return session;
}

export interface CreateNoteInput {
  notebookId?: string;
  title: string;
  blocks: Block[];
  clientId?: string;
}

export function useCreateNote() {
  const notes = useNoteHost().notes;
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (input: CreateNoteInput) => {
      const res = await notes.createNote({
        notebookId: input.notebookId ?? "",
        title: input.title,
        blocks: input.blocks,
        clientId: input.clientId ?? "",
      });
      return createdNote(res);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export interface UpdateNoteInput {
  noteId: string;
  title: string;
  blocks: Block[];
  expectedVersion: bigint;
  optimistic?: boolean;
}

export function useUpdateNote() {
  const host = useNoteHost();
  const notes = host.notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: UpdateNoteInput) => {
      const res = await changeNote(host, input.noteId, () => notes.updateNote({
        noteId: input.noteId,
        title: input.title,
        blocks: input.blocks,
        expectedVersion: input.expectedVersion,
      }));
      return res.note;
    },
    onMutate: async (input: UpdateNoteInput) => {
      if (!input.optimistic) return { previous: [] as PreviousNotes };
      const previous = await snapshotNote(qc, input.noteId);
      const counts = countTasks(input.blocks);
      patchNote(qc, input.noteId, (note) => ({
        ...note,
        title: input.title,
        blocks: input.blocks,
        preview: blocksToPlainText(input.blocks).slice(0, 140),
        taskTotal: counts.total,
        taskDone: counts.done,
      }));
      return { previous };
    },
    onError: (_error, _input, context) => restoreNotes(host, qc, context?.previous),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function useMoveNote() {
  const host = useNoteHost();
  const notes = host.notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { noteId: string; notebookId: string }) => {
      const res = await changeNote(host, input.noteId, () => notes.moveNote(input));
      return res.note;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function useToggleStar() {
  const host = useNoteHost();
  const notes = host.notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { noteId: string; starred: boolean }) => {
      const res = await changeNote(host, input.noteId, () => notes.toggleStar(input));
      return res.note;
    },
    onMutate: async (input: { noteId: string; starred: boolean }) => {
      const previous = await snapshotNote(qc, input.noteId);
      patchNote(qc, input.noteId, (note) => ({ ...note, starred: input.starred }));
      return { previous };
    },
    onError: (_error, _input, context) => restoreNotes(host, qc, context?.previous),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function useArchiveNote() {
  const host = useNoteHost();
  const notes = host.notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { noteId: string; archived: boolean }) => {
      const res = await changeNote(host, input.noteId, () => notes.archiveNote(input));
      return res.note;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function useDeleteNote() {
  const host = useNoteHost();
  const notes = host.notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (noteId: string) => changeNote(host, noteId, () => notes.deleteNote({ noteId })),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function useTrashedNotes() {
  const host = useWatchedHost();
  const notes = host.notes;
  const trash = useQuery({
    queryKey: queryKeys.noteTrash(),
    queryFn: async () => (await notes.listNotes({ trashedOnly: true, pageSize: 200 })).notes,
  });
  return { ...trash, data: host.access.closed ? undefined : trash.data };
}

export function useRestoreNote() {
  const host = useNoteHost();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (noteId: string) => {
      const startedAt = host.access.begin();
      const { note } = await host.notes.restoreNote({ noteId });
      if (note) acceptNotes(host, [note], startedAt);
      return note;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function usePurgeNote() {
  const notes = useNoteHost().notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (noteId: string) => notes.purgeNote({ noteId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function useNoteVersions(noteId: string) {
  const notes = useNoteHost().notes;
  return useOfNote<NoteVersion[]>(noteId, queryKeys.noteVersions(noteId), noteId !== "", [], async () =>
    (await notes.listNoteVersions({ noteId, pageSize: 50 })).versions,
  );
}

export function useNoteVersion(noteId: string, versionId: string) {
  const notes = useNoteHost().notes;
  return useOfNote<NoteVersion | null>(
    noteId,
    queryKeys.noteVersion(noteId, versionId),
    noteId !== "" && versionId !== "",
    null,
    async () => (await notes.getNoteVersion({ noteId, versionId })).version ?? null,
  );
}

export function useRestoreNoteVersion() {
  const notes = useNoteHost().notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { noteId: string; versionId: string }) =>
      (await notes.restoreNoteVersion(input)).note,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function useUploadNoteImage() {
  const notes = useNoteHost().notes;
  return useMutation({
    mutationFn: async (input: { noteId: string; image: Uint8Array; contentType: string }) => {
      const res = await notes.uploadNoteImage(input);
      return res.imageUrl;
    },
  });
}


export function useNoteSearch(
  query: string,
  facet: SearchFacet = FACET_ALL,
  opts: { limit?: number; enabled?: boolean } = {},
) {
  const host = useWatchedHost();
  const trimmed = query.trim();
  const search = useQuery({
    queryKey: queryKeys.noteSearch(trimmed, facet),
    queryFn: () => host.notes.search({ query: trimmed, facet, limit: opts.limit ?? 0 }),
    enabled: trimmed !== "" && (opts.enabled ?? true),
  });
  const data = search.data && {
    ...search.data,
    hits: search.data.hits.filter((hit) => !isNoteHidden(host, hit.noteId)),
  };
  return { ...search, data };
}


export interface ShareTarget {
  noteId?: string;
  notebookId?: string;
}

export function useShares(target: ShareTarget) {
  const notes = useNoteHost().notes;
  const notebookId = target.notebookId ?? "";
  const noteId = target.noteId ?? "";
  return useOfNote<Share[]>(
    notebookId === "" ? noteId : "",
    notebookId !== "" ? queryKeys.noteShares(notebookId, "notebook") : queryKeys.noteShares(noteId, "note"),
    noteId !== "" || notebookId !== "",
    [],
    async () => (await notes.listShares({ noteId, notebookId })).shares,
  );
}

export function useNotebookShareCheck() {
  const notes = useNoteHost().notes;
  return useMutation({
    mutationFn: async (notebookId: string) => (await notes.listShares({ noteId: "", notebookId })).shares,
  });
}

export interface ShareInput {
  subject: ShareSubject;
  memberUserId?: string;
  permission: SharePermission;
}

export function useShareNote() {
  const notes = useNoteHost().notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: ShareInput & { noteId: string }) => {
      const res = await notes.shareNote({
        noteId: input.noteId,
        subject: input.subject,
        memberUserId: input.memberUserId ?? "",
        permission: input.permission,
      });
      return res.share;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function useShareNotebook() {
  const notes = useNoteHost().notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: ShareInput & { notebookId: string }) => {
      const res = await notes.shareNotebook({
        notebookId: input.notebookId,
        subject: input.subject,
        memberUserId: input.memberUserId ?? "",
        permission: input.permission,
      });
      return res.share;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function useUnshare() {
  const notes = useNoteHost().notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ShareTarget & { shareId: string }) =>
      notes.unshare({
        shareId: input.shareId,
        noteId: input.noteId ?? "",
        notebookId: input.notebookId ?? "",
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function useSharedWithMe(pageSize = 0) {
  const host = useWatchedHost();
  const query = useQuery({
    queryKey: queryKeys.sharedWithMe(),
    queryFn: () => admitted(host, () => host.notes.listSharedWithMe({ pageSize })),
  });
  const data = host.access.closed ? undefined : query.data && {
    ...query.data,
    notes: query.data.notes.filter((note) => !isNoteHidden(host, note.id)),
  };
  return { ...query, data };
}


export function useNoteComments(noteId: string, includeResolved = false) {
  const notes = useNoteHost().notes;
  return useOfNote<Comment[]>(
    noteId,
    queryKeys.noteComments(noteId, includeResolved),
    noteId !== "",
    [],
    async () => (await notes.listComments({ noteId, includeResolved })).comments,
  );
}

export function useNoteAttachments(noteId: string) {
  const notes = useNoteHost().notes;
  return useOfNote<Attachment[]>(
    noteId,
    queryKeys.noteAttachments(noteId),
    noteId !== "",
    [],
    async () => (await notes.listAttachments({ noteId })).attachments,
  );
}

export function useAddNoteComment() {
  const host = useNoteHost();
  const notes = host.notes;
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (input: { noteId: string; body: string }) => {
      const res = await changeNote(host, input.noteId, () => notes.addComment(input));
      return res.comment;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function useResolveComment() {
  const notes = useNoteHost().notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { commentId: string; resolved: boolean }) => {
      const res = await notes.resolveComment(input);
      return res.comment;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}


export function useActivity(noteId: string, limit = 0) {
  const notes = useNoteHost().notes;
  return useOfNote<Activity[]>(noteId, queryKeys.noteActivity(noteId), noteId !== "", [], async () =>
    (await notes.listActivity({ noteId, limit })).activity,
  );
}


type PreviousNotes = [readonly unknown[], unknown][];

async function snapshotNote(
  qc: ReturnType<typeof useQueryClient>,
  noteId: string,
): Promise<PreviousNotes> {
  await qc.cancelQueries({ queryKey: queryKeys.note(noteId) });
  await qc.cancelQueries(NOTE_LISTS);
  return [
    [queryKeys.note(noteId), qc.getQueryData(queryKeys.note(noteId))],
    ...qc.getQueriesData(NOTE_LISTS),
  ];
}

function restoreNotes(
  host: NoteHost,
  qc: ReturnType<typeof useQueryClient>,
  previous: PreviousNotes | undefined,
) {
  for (const [key, data] of previous ?? []) {
    qc.setQueryData(key, withoutNotes(key, data, (id) => isNoteHidden(host, id)));
  }
}

function patchNote(
  qc: ReturnType<typeof useQueryClient>,
  noteId: string,
  patch: (note: Note) => Note,
) {
  qc.setQueryData<Note | null>(queryKeys.note(noteId), (note) => (note ? patch(note) : note));
  qc.setQueriesData<NoteListData<Note>>(NOTE_LISTS, (data) => patchNoteList(data, noteId, patch));
}
