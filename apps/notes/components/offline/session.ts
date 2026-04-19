import type { PendingEdit } from "@fm/api/journal";
import type { Note, Notebook } from "@fm/sdk/notes/v1/notes_pb";

import type { NoteStore, Scope } from "./noteStore.ts";

export interface ReplicaChanges {
  notes: Note[];
  notebooks: Notebook[];
  removedNoteIds: string[];
  removedNotebookIds: string[];
  cursor: string;
  reset: boolean;
}

export interface SessionSnapshot {
  ready: boolean;
  broken: boolean;
  edits: PendingEdit[];
  unreadable: string[];
  notice: number;
}

const EDIT = "edit:";
const NOTICE = "notice";
const UNREADABLE = "unreadable:";
const CAPTURES_UNREADABLE = "captures-unreadable-";

export interface SessionCodec {
  encodeEdit: (edit: PendingEdit) => string;
  decodeEdit: (data: string) => PendingEdit;
  encodeNote: (note: Note) => string;
  decodeNote: (data: string) => Note;
  encodeNotebook: (notebook: Notebook) => string;
  decodeNotebook: (data: string) => Notebook;
}

export class OfflineSession {
  readonly scope: Scope;
  private readonly store: NoteStore;
  private readonly codec: SessionCodec;
  private edits = new Map<string, PendingEdit>();
  private unreadable: string[] = [];
  private notice = 0;
  private ready = false;
  private failed = false;
  private closed = false;
  private wiped = false;
  private static draining: Promise<unknown> = Promise.resolve();
  private tail: Promise<unknown> = Promise.resolve();
  private latest = new Map<string, string | null>();
  private listeners = new Set<() => void>();
  private current: SessionSnapshot;

  constructor(store: NoteStore, scope: Scope, codec: SessionCodec) {
    this.store = store;
    this.codec = codec;
    this.scope = scope;
    this.current = this.build();
  }

  async load(): Promise<void> {
    try {
      await OfflineSession.draining;
      await this.store.wipeReplica(this.scope);
      const sameFamily = this.scope.familyId !== "";
      for (const entry of await this.store.pending(this.scope.userId)) {
        if (entry.id === NOTICE) {
          this.notice = Number(entry.data) || 0;
        } else if (entry.id.startsWith(EDIT)) {
          if (!sameFamily) continue;
          if (entry.familyId !== this.scope.familyId) {
            this.notice += 1;
            await this.store.putPending(this.scope.userId, { id: NOTICE, familyId: "", data: String(this.notice) });
            await this.store.removePending(this.scope.userId, entry.id);
            continue;
          }
          try {
            const edit = this.codec.decodeEdit(entry.data);
            this.edits.set(edit.noteId, edit);
          } catch (error) {
            console.warn("[notes] an unsent edit could not be read and is kept", error);
            const aside = `${UNREADABLE}${entry.id}:${Date.now()}`;
            await this.store.putPending(this.scope.userId, { id: aside, familyId: entry.familyId, data: entry.data });
            await this.store.removePending(this.scope.userId, entry.id);
            this.unreadable.push(aside);
          }
        } else if (entry.id.startsWith(UNREADABLE) || entry.id.startsWith(CAPTURES_UNREADABLE)) {
          this.unreadable.push(entry.id);
        }
      }
      this.ready = true;
    } catch (error) {
      this.failed = true;
      throw error;
    } finally {
      this.publish();
    }
  }

  get loaded(): boolean {
    return this.ready;
  }

  get broken(): boolean {
    return this.failed;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  snapshot = (): SessionSnapshot => this.current;

  restore = (noteId: string): PendingEdit | undefined => this.edits.get(noteId);

  entries = (): PendingEdit[] => [...this.edits.values()];

  save = (noteId: string, edit: PendingEdit | null): Promise<void> => {
    if (this.closed || !this.ready) return Promise.reject(new Error("the local store is not available"));
    if (edit) this.edits.set(noteId, edit);
    else this.edits.delete(noteId);
    this.publish();
    this.latest.set(noteId, edit ? this.codec.encodeEdit(edit) : null);
    const run = this.tail.then(() => this.write(noteId));
    this.tail = run.catch(() => undefined);
    OfflineSession.draining = Promise.all([OfflineSession.draining, this.tail]).then(() => undefined);
    return run;
  };

  private async write(noteId: string): Promise<void> {
    if (this.wiped || !this.latest.has(noteId)) return;
    const data = this.latest.get(noteId) ?? null;
    this.latest.delete(noteId);
    try {
      if (data === null) await this.store.removePending(this.scope.userId, EDIT + noteId);
      else await this.store.putPending(this.scope.userId, { id: EDIT + noteId, familyId: this.scope.familyId, data });
    } catch (error) {
      if (!this.latest.has(noteId)) this.latest.set(noteId, data);
      throw error;
    }
  }

  stored(): Promise<unknown> {
    return this.tail;
  }

  async dismissNotice(): Promise<void> {
    this.notice = 0;
    this.publish();
    await this.store.removePending(this.scope.userId, NOTICE);
  }

  async discardUnreadable(id: string): Promise<void> {
    await this.store.removePending(this.scope.userId, id);
    this.unreadable = this.unreadable.filter((kept) => kept !== id);
    this.publish();
  }

  async held(): Promise<number> {
    const found = await this.store.pending(this.scope.userId);
    return found.filter((entry) => entry.id !== NOTICE).length;
  }

  close(): void {
    this.closed = true;
    this.listeners.clear();
  }

  async wipeOwn(): Promise<void> {
    await this.tail;
    this.wiped = true;
    this.close();
    await this.store.wipeOutbox(this.scope.userId);
  }

  notes = async (): Promise<Note[]> =>
    (await this.store.listNotes(this.scope)).map((record) => this.codec.decodeNote(record.data));

  note = async (id: string): Promise<Note | null> => {
    const record = await this.store.getNote(this.scope, id);
    return record ? this.codec.decodeNote(record.data) : null;
  };

  notebooks = async (): Promise<Notebook[]> =>
    (await this.store.listNotebooks(this.scope)).map((record) => this.codec.decodeNotebook(record.data));

  cursor = (): Promise<string> => this.store.cursor(this.scope);

  apply = async (changes: ReplicaChanges): Promise<void> => {
    if (this.closed) return;
    await this.store.applyChanges(this.scope, {
      notes: changes.notes.map((note) => ({ id: note.id, data: this.codec.encodeNote(note) })),
      notebooks: changes.notebooks.map((notebook) => ({ id: notebook.id, data: this.codec.encodeNotebook(notebook) })),
      removedNoteIds: changes.removedNoteIds,
      removedNotebookIds: changes.removedNotebookIds,
      cursor: changes.cursor,
      reset: changes.reset,
    });
  };

  put = async (note: Note): Promise<void> => {
    if (this.closed) return;
    await this.store.putNote(this.scope, { id: note.id, data: this.codec.encodeNote(note) });
  };

  private build(): SessionSnapshot {
    return {
      ready: this.ready,
      broken: this.failed,
      edits: [...this.edits.values()],
      unreadable: [...this.unreadable],
      notice: this.notice,
    };
  }

  private publish(): void {
    this.current = this.build();
    for (const listener of this.listeners) listener();
  }
}
