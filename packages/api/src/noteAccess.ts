import { Code } from "@connectrpc/connect";
import type { Note } from "@fm/sdk/notes/v1/notes_pb";
import type { QueryClient } from "@tanstack/react-query";

import { errorReason } from "./errors.ts";
import type { NoteJournal, PendingEdit } from "./noteJournal.ts";
import { isNoteRefusal, syncReplica, type ChangePage, type NoteReplica } from "./noteOffline.ts";
import { noteSyncsOf, type NoteSync } from "./noteSync.ts";
import { queryKeys } from "./queryKeys.ts";

const LOST = Code[Code.NotFound];
const VIEW_ONLY = Code[Code.PermissionDenied];
const NOTE_NOT_FOUND = "note_not_found";
const HISTORY = new Set(["versions", "version"]);
const OF_ONE_NOTE = new Set(["comments", "activity", "attachments", "versions", "version"]);

export class NoteAccess {
  private clock = 0;
  private refusedAt = new Map<string, number>();
  private fetched = new Map<string, Note>();
  private listeners = new Set<() => void>();
  private refusalListeners = new Set<(ids: readonly string[]) => void>();
  private changes = 0;
  private viewOnlyAt = new Map<string, number>();
  private shut = false;
  known: { notes: Set<string>; notebooks: Set<string> } | null = null;

  begin(): number {
    return ++this.clock;
  }

  refuse(id: string): boolean {
    const fresh = !this.refusedAt.has(id);
    this.refusedAt.set(id, ++this.clock);
    this.fetched.delete(id);
    if (fresh) this.changed();
    return fresh;
  }

  has(id: string): boolean {
    return this.refusedAt.has(id);
  }

  admits(id: string, startedAt: number): boolean {
    return startedAt > (this.refusedAt.get(id) ?? 0);
  }

  clear(id: string): boolean {
    const cleared = this.refusedAt.delete(id);
    if (cleared) this.changed();
    return cleared;
  }

  get closed(): boolean {
    return this.shut;
  }

  setClosed(closed: boolean): boolean {
    if (closed === this.shut) return false;
    this.shut = closed;
    this.known = null;
    this.fetched.clear();
    this.changed();
    return true;
  }

  noteRights(note: Note): void {
    if (note.canEdit) this.viewOnlyAt.delete(note.id);
    else this.viewOnlyAt.set(note.id, this.clock);
  }

  admitsHistory(id: string, startedAt: number): boolean {
    return this.admits(id, startedAt) && startedAt > (this.viewOnlyAt.get(id) ?? 0);
  }

  remember(note: Note): void {
    if (!this.shut && !this.has(note.id)) this.fetched.set(note.id, note);
  }

  recall(id: string): Note | undefined {
    return this.fetched.get(id);
  }

  changed(): void {
    this.changes += 1;
    for (const listener of this.listeners) listener();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly onRefused = (listener: (ids: readonly string[]) => void): (() => void) => {
    this.refusalListeners.add(listener);
    return () => this.refusalListeners.delete(listener);
  };

  announceRefused(ids: readonly string[]): void {
    for (const listener of this.refusalListeners) {
      try {
        listener(ids);
      } catch (error) {
        console.warn("[notes] a listener failed on a refused note", error);
      }
    }
  }

  readonly version = (): number => this.changes;
}

export interface AccessHost {
  access: NoteAccess;
  client: QueryClient | null;
  journal?: NoteJournal;
  replica?: NoteReplica;
}

export function isNoteLost(edit: PendingEdit | undefined): boolean {
  return edit?.rejected === LOST;
}

export function isNoteHidden(host: AccessHost, id: string): boolean {
  return host.access.closed || host.access.has(id) || isNoteLost(host.journal?.restore(id));
}

export function isNoteGone(error: unknown): boolean {
  return (error as { code?: Code } | null)?.code === Code.NotFound && errorReason(error) === NOTE_NOT_FOUND;
}

export function withoutNotes(key: readonly unknown[], data: unknown, gone: (id: string) => boolean): unknown {
  if (data === null || data === undefined || key[0] !== "notes") return data;
  const keep = <T extends { id: string }>(notes: readonly T[]) =>
    notes.some((note) => gone(note.id)) ? notes.filter((note) => !gone(note.id)) : notes;
  const kind = String(key[1]);
  if (kind === "detail") return gone(String(key[2])) ? null : data;
  if (kind === "shares") return key[2] === "note" && gone(String(key[3])) ? [] : data;
  if (OF_ONE_NOTE.has(kind)) {
    if (!gone(String(key[2]))) return data;
    return kind === "version" ? null : [];
  }
  if (kind === "replica" && key[3] === "note") return gone(String(key[4])) ? null : data;
  if (kind === "replica" && key[3] === "list") return keep(data as { id: string }[]);
  if (kind === "list") {
    if (Array.isArray(data)) return keep(data as { id: string }[]);
    const paged = data as { pages: { notes: readonly { id: string }[] }[] };
    const pages = paged.pages.map((page) => {
      const notes = keep(page.notes);
      return notes === page.notes ? page : { ...page, notes };
    });
    return pages.some((page, index) => page !== paged.pages[index]) ? { ...paged, pages } : data;
  }
  if (kind === "sharedWithMe") {
    const shared = data as { notes: readonly { id: string }[] };
    const notes = keep(shared.notes);
    return notes === shared.notes ? data : { ...shared, notes };
  }
  if (kind === "search") {
    const found = data as { hits: { noteId: string }[] };
    return found.hits.some((hit) => gone(hit.noteId))
      ? { ...found, hits: found.hits.filter((hit) => !gone(hit.noteId)) }
      : data;
  }
  return data;
}

function spansNotes(key: readonly unknown[]): boolean {
  const kind = String(key[1]);
  return kind !== "detail" && kind !== "replica" && !OF_ONE_NOTE.has(kind);
}

export function refreshNoteLists(client: QueryClient | null): void {
  void client?.invalidateQueries({ queryKey: queryKeys.notes, predicate: (query) => spansNotes(query.queryKey) });
}

export function closeNotes(host: AccessHost): void {
  if (!host.access.setClosed(true)) return;
  void host.client?.cancelQueries({ queryKey: queryKeys.notes });
  purge(host.client, () => true);
  host.client?.removeQueries({ queryKey: queryKeys.notes, type: "inactive" });
}

export function openNotes(host: AccessHost): void {
  if (host.access.setClosed(false)) void host.client?.invalidateQueries({ queryKey: queryKeys.notes });
}

export async function changeNote<T>(host: AccessHost, noteId: string, send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  } catch (error) {
    if (isNoteGone(error)) await refuseNotes(host, [noteId]);
    throw error;
  }
}

function editsOf(host: AccessHost, noteId: string) {
  const live = noteSyncsOf<NoteSync>(host, noteId);
  const idle = (host.journal?.entries() ?? []).filter(({ key, edit }) => edit.noteId === noteId && !live.has(key));
  return { live: [...live.values()], idle };
}

function mark(host: AccessHost, key: string, edit: PendingEdit, rejected: string | undefined): void {
  void host.journal
    ?.save(key, { ...edit, rejected })
    .catch((error: unknown) => console.warn("[notes] the state of an unsent edit was not stored", error));
}

function purge(client: QueryClient | null, gone: (id: string) => boolean, kinds?: ReadonlySet<string>): void {
  for (const query of client?.getQueryCache().findAll({ queryKey: queryKeys.notes }) ?? []) {
    if (kinds && !kinds.has(String(query.queryKey[1]))) continue;
    const { data, dataUpdatedAt } = query.state;
    const next = withoutNotes(query.queryKey, data, gone);
    if (next !== data) client?.setQueryData(query.queryKey, next, { updatedAt: dataUpdatedAt });
  }
}

export async function refuseNotes(host: AccessHost, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const refused = new Set(ids);
  const fresh = ids.filter((id) => host.access.refuse(id));
  host.access.announceRefused(ids);
  purge(host.client, (id) => refused.has(id));
  for (const id of ids) {
    const { live, idle } = editsOf(host, id);
    for (const sync of live) sync.refuse(LOST);
    for (const { key, edit } of idle) if (!isNoteLost(edit)) mark(host, key, edit, LOST);
  }
  if (fresh.length > 0) refreshNoteLists(host.client);
  const replica = host.replica;
  if (!replica) return;
  await Promise.all(
    ids.map((id) =>
      replica.forget(id).catch((error: unknown) => console.warn("[notes] the local copy was not erased", error)),
    ),
  );
}

async function bringBack(host: AccessHost, note: Note): Promise<void> {
  try {
    await host.replica?.add(note);
    if (host.access.has(note.id)) await host.replica?.forget(note.id);
  } catch (error) {
    console.warn("[notes] the local copy was not brought back", error);
  }
}

export function acceptNotes(host: AccessHost, notes: readonly Note[], startedAt: number): Note[] {
  const admitted = notes.filter((note) => host.access.admits(note.id, startedAt));
  for (const note of admitted) host.access.noteRights(note);
  const viewed = new Set(admitted.filter((note) => !note.canEdit).map((note) => note.id));
  if (viewed.size > 0) purge(host.client, (id) => viewed.has(id), HISTORY);
  const entries = host.journal?.entries() ?? [];
  const lost = new Set(entries.filter(({ edit }) => isNoteLost(edit)).map(({ edit }) => edit.noteId));
  let cleared = false;
  for (const note of admitted) {
    const regained = host.access.clear(note.id);
    if (!regained && !lost.has(note.id)) continue;
    cleared = true;
    const { live, idle } = editsOf(host, note.id);
    for (const sync of live) sync.allow(note.canEdit);
    for (const { key, edit } of idle) {
      if (isNoteLost(edit)) mark(host, key, edit, note.canEdit ? undefined : VIEW_ONLY);
    }
    void bringBack(host, note);
    void host.client?.invalidateQueries({
      queryKey: queryKeys.notes,
      predicate: ({ queryKey: key }) => OF_ONE_NOTE.has(String(key[1])) && key[2] === note.id,
    });
    void host.client?.invalidateQueries({ queryKey: queryKeys.note(note.id), refetchType: "none" });
  }
  if (cleared) {
    host.access.changed();
    refreshNoteLists(host.client);
  }
  return admitted;
}

export async function fetchNote(
  host: AccessHost,
  id: string,
  get: () => Promise<Note | undefined>,
): Promise<Note | null> {
  const startedAt = host.access.begin();
  try {
    const note = await get();
    if (!note || acceptNotes(host, [note], startedAt).length === 0) return null;
    host.access.remember(note);
    return note;
  } catch (error) {
    if (!isNoteRefusal(error)) throw error;
    await refuseNotes(host, [id]);
    return null;
  }
}

export async function fetchOfNote<T>(
  host: AccessHost,
  noteId: string,
  key: readonly unknown[],
  empty: T,
  get: () => Promise<T>,
): Promise<T> {
  const startedAt = host.access.begin();
  try {
    const data = await get();
    const admitted = HISTORY.has(String(key[1]))
      ? host.access.admitsHistory(noteId, startedAt)
      : host.access.admits(noteId, startedAt);
    return admitted ? data : empty;
  } catch (error) {
    if (noteId !== "" && isNoteGone(error)) {
      await refuseNotes(host, [noteId]);
      return empty;
    }
    if (isNoteRefusal(error)) host.client?.setQueryData(key, empty);
    throw error;
  }
}

async function idsIn(replica: NoteReplica) {
  const [notes, notebooks] = await Promise.all([replica.notes(), replica.notebooks()]);
  return {
    notes: new Set(notes.map((note) => note.id)),
    notebooks: new Set(notebooks.map((notebook) => notebook.id)),
  };
}

export async function syncNotes(host: AccessHost, list: (cursor: string) => Promise<ChangePage>): Promise<void> {
  const replica = host.replica;
  if (!replica) return;
  const before = host.access.known ?? (await idsIn(replica));
  host.access.known = before;
  await syncReplica(async (cursor) => {
    const startedAt = host.access.begin();
    const page = await list(cursor);
    if (cursor !== "") await refuseNotes(host, page.removedNoteIds);
    return { ...page, notes: acceptNotes(host, page.notes, startedAt) };
  }, replica);
  const after = await idsIn(replica);
  if (host.access.known !== before) return;
  host.access.known = after;
  const rejected = (host.journal?.entries() ?? []).filter(({ edit }) => edit.rejected).map(({ edit }) => edit.noteId);
  const missing = new Set([...before.notes, ...rejected].filter((id) => !after.notes.has(id)));
  await refuseNotes(host, [...missing]);
  if ([...before.notebooks].some((id) => !after.notebooks.has(id))) refreshNoteLists(host.client);
}

export interface NoteView {
  data: Note | null;
  isPending: boolean;
  unavailable: boolean;
}

export function viewNote(input: {
  hidden: boolean;
  network: { data: Note | null | undefined; isPending: boolean; fetchStatus: string };
  recalled: Note | undefined;
  stored: Note | null | undefined;
  reading: boolean;
  unsent: boolean;
}): NoteView {
  const { hidden, network, recalled, stored, reading, unsent } = input;
  if (hidden) return { data: null, isPending: false, unavailable: true };
  const kept = recalled && stored ? (stored.version > recalled.version ? stored : recalled) : (recalled ?? stored);
  const data = network.data ?? kept ?? null;
  if (data) return { data, isPending: false, unavailable: false };
  const waiting = reading || (network.isPending && (network.fetchStatus === "fetching" || !unsent));
  return { data: null, isPending: waiting, unavailable: !waiting };
}
