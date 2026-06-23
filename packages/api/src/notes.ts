import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import type {
  Block,
  Note,
  NoteSort,
  SearchFacet,
  SharePermission,
  ShareSubject,
} from "@fm/sdk/notes/v1/notes_pb";

import { blocksToPlainText, countTasks } from "./noteBlocks.ts";
import { flattenNotePages, patchNoteList, type NoteListData } from "./noteLists.ts";
import type { PendingEdit } from "./noteJournal.ts";
import {
  filterReplicaNotes,
  isAccessRefusal,
  isNoteRefusal,
  noteFromEdit,
  syncReplica,
  showNote,
  withPendingEdit,
  type ShownNote,
} from "./noteOffline.ts";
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

function pendingEditOf(host: NoteHost, noteId: string): PendingEdit | undefined {
  return host.journal?.restore(noteId);
}


export function useNotebooks(includeArchived = false) {
  const notes = useNoteHost().notes;
  const network = useQuery({
    queryKey: queryKeys.notebooks(includeArchived),
    queryFn: async () => (await notes.listNotebooks({ includeArchived })).notebooks,
  });
  const local = useReplicaQuery(["notebooks", includeArchived], async (host) =>
    (await host.replica!.notebooks()).filter((notebook) => includeArchived || !notebook.archived),
  );
  const fallback = isAccessRefusal(network.error) ? undefined : local.data;
  return { ...network, data: network.data ?? fallback };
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
  sort?: NoteSort;
  pageSize?: number;
}

const NOTE_LISTS = { queryKey: [...queryKeys.notes, "list"] } as const;

export function useNotes(filters: NoteListFilters = {}, opts: { enabled?: boolean } = {}) {
  const notes = useNoteHost().notes;
  const host = useNoteHost();
  const enabled = opts.enabled ?? true;
  const network = useInfiniteQuery({
    queryKey: [...queryKeys.notesList(filters), "pages"] as const,
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      notes.listNotes({
        notebookId: filters.notebookId ?? "",
        starredOnly: filters.starredOnly ?? false,
        includeArchived: filters.includeArchived ?? false,
        archivedOnly: filters.archivedOnly ?? false,
        sharedOnly: filters.sharedOnly ?? false,
        sort: filters.sort,
        pageSize: filters.pageSize ?? 0,
        pageToken: pageParam,
      }),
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
    data: found?.map((note) => withPendingEdit(note, pendingEditOf(host, note.id))),
    isPending: network.isPending && found === undefined,
  };
}

export function useNote(id: string, opts: { pollMs?: number } = {}) {
  const host = useNoteHost();
  const network = useQuery({
    queryKey: queryKeys.note(id),
    queryFn: async () => {
      try {
        return (await host.notes.getNote({ noteId: id })).note ?? null;
      } catch (error) {
        if (isNoteRefusal(error)) {
          await host.replica?.forget(id).catch((failure: unknown) => console.warn("[notes] copy not erased", failure));
        }
        throw error;
      }
    },
    enabled: id !== "",
    refetchInterval: opts.pollMs ?? false,
  });
  const shown = useRef<ShownNote<Note> | null>(null);
  const local = useReplicaQuery(["note", id], async (current) => {
    const stored = await current.replica!.note(id);
    if (stored) return stored;
    const edit = pendingEditOf(current, id);
    return edit ? noteFromEdit(edit, current.familyId) : null;
  });
  const edit = pendingEditOf(host, id);
  const view = showNote(
    id,
    network,
    local.data ?? undefined,
    edit ? noteFromEdit(edit, host.familyId) : undefined,
    shown.current,
  );
  shown.current = view.shown;
  return { ...network, data: view.data, isPending: view.isPending };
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
    send: (ops) => host.notes.applyNoteOps({ noteId, ops }),
    nextId: () => `${prefix}-${++issued}`,
    onSaved: (saved) => {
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

export function useNoteOfflineSync(online: boolean) {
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
        const replica = host.replica;
        if (!replica) return;
        await syncReplica((cursor) => host.notes.listNoteChanges({ cursor }), replica);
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
  }, [online, host, qc]);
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
      return res.note;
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
  const notes = useNoteHost().notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: UpdateNoteInput) => {
      const res = await notes.updateNote({
        noteId: input.noteId,
        title: input.title,
        blocks: input.blocks,
        expectedVersion: input.expectedVersion,
      });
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
    onError: (_error, _input, context) => restoreNotes(qc, context?.previous),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function useMoveNote() {
  const notes = useNoteHost().notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { noteId: string; notebookId: string }) => {
      const res = await notes.moveNote(input);
      return res.note;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function useToggleStar() {
  const notes = useNoteHost().notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { noteId: string; starred: boolean }) => {
      const res = await notes.toggleStar(input);
      return res.note;
    },
    onMutate: async (input: { noteId: string; starred: boolean }) => {
      const previous = await snapshotNote(qc, input.noteId);
      patchNote(qc, input.noteId, (note) => ({ ...note, starred: input.starred }));
      return { previous };
    },
    onError: (_error, _input, context) => restoreNotes(qc, context?.previous),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function useArchiveNote() {
  const notes = useNoteHost().notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { noteId: string; archived: boolean }) => {
      const res = await notes.archiveNote(input);
      return res.note;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function useDeleteNote() {
  const notes = useNoteHost().notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (noteId: string) => notes.deleteNote({ noteId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notes }),
  });
}

export function useTrashedNotes() {
  const notes = useNoteHost().notes;
  return useQuery({
    queryKey: queryKeys.noteTrash(),
    queryFn: async () => (await notes.listNotes({ trashedOnly: true, pageSize: 200 })).notes,
  });
}

export function useRestoreNote() {
  const notes = useNoteHost().notes;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (noteId: string) => (await notes.restoreNote({ noteId })).note,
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
  return useQuery({
    queryKey: queryKeys.noteVersions(noteId),
    queryFn: async () => (await notes.listNoteVersions({ noteId, pageSize: 50 })).versions,
    enabled: noteId !== "",
  });
}

export function useNoteVersion(noteId: string, versionId: string) {
  const notes = useNoteHost().notes;
  return useQuery({
    queryKey: queryKeys.noteVersion(noteId, versionId),
    queryFn: async () => (await notes.getNoteVersion({ noteId, versionId })).version ?? null,
    enabled: noteId !== "" && versionId !== "",
  });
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
  const notes = useNoteHost().notes;
  const trimmed = query.trim();
  return useQuery({
    queryKey: queryKeys.noteSearch(trimmed, facet),
    queryFn: () => notes.search({ query: trimmed, facet, limit: opts.limit ?? 0 }),
    enabled: trimmed !== "" && (opts.enabled ?? true),
  });
}


export interface ShareTarget {
  noteId?: string;
  notebookId?: string;
}

export function useShares(target: ShareTarget) {
  const notes = useNoteHost().notes;
  const noteId = target.noteId ?? "";
  const notebookId = target.notebookId ?? "";
  return useQuery({
    queryKey: notebookId !== ""
      ? queryKeys.noteShares(notebookId, "notebook")
      : queryKeys.noteShares(noteId, "note"),
    queryFn: async () => (await notes.listShares({ noteId, notebookId })).shares,
    enabled: noteId !== "" || notebookId !== "",
  });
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
  const notes = useNoteHost().notes;
  return useQuery({
    queryKey: queryKeys.sharedWithMe(),
    queryFn: () => notes.listSharedWithMe({ pageSize }),
  });
}


export function useNoteComments(noteId: string, includeResolved = false) {
  const notes = useNoteHost().notes;
  return useQuery({
    queryKey: queryKeys.noteComments(noteId, includeResolved),
    queryFn: async () => (await notes.listComments({ noteId, includeResolved })).comments,
    enabled: noteId !== "",
  });
}

export function useAddNoteComment() {
  const notes = useNoteHost().notes;
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (input: { noteId: string; body: string }) => {
      const res = await notes.addComment(input);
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
  return useQuery({
    queryKey: queryKeys.noteActivity(noteId),
    queryFn: async () => (await notes.listActivity({ noteId, limit })).activity,
    enabled: noteId !== "",
  });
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

function restoreNotes(qc: ReturnType<typeof useQueryClient>, previous: PreviousNotes | undefined) {
  for (const [key, data] of previous ?? []) qc.setQueryData(key, data);
}

function patchNote(
  qc: ReturnType<typeof useQueryClient>,
  noteId: string,
  patch: (note: Note) => Note,
) {
  qc.setQueryData<Note | null>(queryKeys.note(noteId), (note) => (note ? patch(note) : note));
  qc.setQueriesData<NoteListData<Note>>(NOTE_LISTS, (data) => patchNoteList(data, noteId, patch));
}
