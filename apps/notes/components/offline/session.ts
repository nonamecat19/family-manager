import type { JournalEntry, PendingEdit } from "@fm/api/journal";
import type { Note, Notebook } from "@fm/sdk/notes/v1/notes_pb";

import { decodeUpload, type QueuedUpload } from "../attachments/uploads.ts";
import { FAMILY_CHANGED, FAMILY_UNKNOWN, decodeCapture, readLegacyQueue, type QueuedNote } from "./captures.ts";
import type { NoteStore, PendingEntry, Scope } from "./noteStore.ts";
import { Outbox, type OutboxKind, type OutboxRow } from "./outbox.ts";
import type { Presence } from "./presence.ts";

export interface ReplicaChanges {
  notes: Note[];
  notebooks: Notebook[];
  removedNoteIds: string[];
  removedNotebookIds: string[];
  from: string;
  cursor: string;
  reset: boolean;
}

export interface Draft {
  key: string;
  familyId: string;
  text: string;
  stray: boolean;
}

export interface SessionSnapshot {
  ready: boolean;
  member: boolean;
  broken: boolean;
  unstored: boolean;
  sending: boolean;
  edits: JournalEntry[];
  captures: QueuedNote[];
  uploads: QueuedUpload[];
  drafts: Draft[];
  unreadable: string[];
  notice: number;
}

export interface SessionCodec {
  encodeEdit: (edit: PendingEdit) => string;
  decodeEdit: (data: string) => PendingEdit;
  ownText: (edit: PendingEdit) => string;
  encodeNote: (note: Note) => string;
  decodeNote: (data: string) => Note;
  encodeNotebook: (notebook: Notebook) => string;
  decodeNotebook: (data: string) => Notebook;
}

export interface LegacyQueueFiles {
  read: (ownerId: string) => Promise<string | null>;
  remove: (ownerId: string) => Promise<void>;
}

export interface SessionDeps {
  store: NoteStore;
  codec: SessionCodec;
  presence: Presence;
  legacy?: LegacyQueueFiles;
}

export type Deliver = (note: QueuedNote) => Promise<string | null>;

export type DeliverUpload = (upload: QueuedUpload) => Promise<string | null>;

const COPY = "~";
const FORMER = "former-";

export class OfflineSession {
  readonly scope: Scope;
  readonly created = new Map<string, string>();
  private readonly store: NoteStore;
  private readonly codec: SessionCodec;
  private readonly legacy?: LegacyQueueFiles;
  private readonly outbox: Outbox;
  private edits = new Map<string, PendingEdit>();
  private captures = new Map<string, QueuedNote>();
  private uploads = new Map<string, QueuedUpload>();
  private drafts = new Map<string, Draft>();
  private unkept = new Set<string>();
  private unreadable: string[] = [];
  private notices: string[] = [];
  private ready = false;
  private member = false;
  private left = false;
  private failed = false;
  private closed = false;
  private copies = 0;
  private adopting: Promise<void> | null = null;
  private sending: Promise<void> | null = null;
  private uploading: Promise<void> | null = null;
  private listeners = new Set<() => void>();
  private current: SessionSnapshot;

  constructor(scope: Scope, deps: SessionDeps) {
    this.scope = scope;
    this.store = deps.store;
    this.codec = deps.codec;
    this.legacy = deps.legacy;
    this.outbox = new Outbox(deps.store, scope.userId, deps.presence);
    this.current = this.build();
  }

  async load(): Promise<void> {
    try {
      await this.outbox.open();
      await this.store.wipeReplica(this.scope);
      this.member = await this.store.isMember(this.scope);
      for (const row of await this.outbox.abandoned()) await this.place(row, true);
      await this.importLegacy();
      this.ready = true;
    } catch (error) {
      this.failed = true;
      throw error;
    } finally {
      this.publish();
    }
  }

  confirmFamily = async (): Promise<void> => {
    if (this.closed || (this.member && !this.left)) return;
    this.member = true;
    this.left = false;
    this.publish();
    await this.store.confirmMember(this.scope);
  };

  leaveFamily = async (): Promise<void> => {
    this.member = false;
    this.left = true;
    this.publish();
    await this.store.wipeReplica();
  };

  adopt = (): Promise<void> => {
    if (!this.ready || this.closed) return Promise.resolve();
    this.adopting ??= (async () => {
      for (const key of this.unkept) void this.keepDraft(key, this.drafts.get(key)?.familyId ?? "");
      const rows = await this.outbox.abandoned();
      for (const row of rows) await this.place(row, false);
      if (rows.length > 0) this.publish();
    })().finally(() => {
      this.adopting = null;
    });
    return this.adopting;
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  snapshot = (): SessionSnapshot => this.current;

  restore = (key: string): PendingEdit | undefined => this.edits.get(key);

  entries = (): JournalEntry[] => [...this.edits].map(([key, edit]) => ({ key, edit }));

  save = (key: string, edit: PendingEdit | null): Promise<void> => {
    if (this.closed || !this.ready) return Promise.reject(new Error("the local store is not available"));
    if (edit) this.edits.set(key, edit);
    else this.edits.delete(key);
    this.publish();
    return this.outbox.write("edit", key, this.scope.familyId, edit ? this.codec.encodeEdit(edit) : null);
  };

  capture = async (note: Omit<QueuedNote, "familyId" | "rejection">): Promise<void> => {
    if (this.closed || !this.ready || this.scope.familyId === "") {
      throw new Error("the local store is not available");
    }
    const item: QueuedNote = { ...note, familyId: this.scope.familyId };
    await this.outbox.add("capture", item.clientId, item.familyId ?? "", JSON.stringify(item));
    this.captures.set(item.clientId, item);
    this.publish();
  };

  sendCaptures = (deliver: Deliver): Promise<void> => {
    if (!this.ready || this.closed || this.scope.familyId === "") return Promise.resolve();
    if (!this.sending) {
      this.sending = this.deliverAll(deliver).finally(() => {
        this.sending = null;
        this.publish();
      });
      this.publish();
    }
    return this.sending;
  };

  queueUpload = async (upload: Omit<QueuedUpload, "familyId">): Promise<void> => {
    if (!this.ready || this.closed || this.scope.familyId === "") {
      throw new Error("the local store is not available");
    }
    const item: QueuedUpload = { ...upload, familyId: this.scope.familyId };
    await this.outbox.add("upload", item.id, item.familyId, JSON.stringify(item));
    this.uploads.set(item.id, item);
    this.publish();
  };

  sendUploads = (deliver: DeliverUpload): Promise<void> => {
    if (!this.ready || this.closed || this.scope.familyId === "") return Promise.resolve();
    this.uploading ??= this.deliverUploads(deliver).finally(() => {
      this.uploading = null;
    });
    return this.uploading;
  };

  updateUpload = async (item: QueuedUpload): Promise<void> => {
    if (!this.uploads.has(item.id)) return;
    this.uploads.set(item.id, item);
    this.publish();
    await this.outbox.write("upload", item.id, item.familyId, JSON.stringify(item));
  };

  discardUpload = async (id: string): Promise<void> => {
    this.uploads.delete(id);
    this.publish();
    await this.outbox.write("upload", id, "", null);
  };

  refile = async (clientId: string): Promise<void> => {
    const item = this.captures.get(clientId);
    if (!item) return;
    const { rejection: _rejection, ...rest } = item;
    await this.updateCapture({ ...rest, notebookId: "", familyId: item.familyId || this.scope.familyId });
  };

  discardCapture = async (clientId: string): Promise<void> => {
    this.captures.delete(clientId);
    this.publish();
    await this.outbox.write("capture", clientId, "", null);
  };

  draft = (key: string): string => {
    const found = this.drafts.get(key);
    return found && !found.stray ? found.text : "";
  };

  setDraft = (key: string, text: string): void => {
    if (text === (this.drafts.get(key)?.text ?? "")) return;
    const familyId = this.drafts.get(key)?.familyId ?? this.scope.familyId;
    if (text === "") this.drafts.delete(key);
    else this.drafts.set(key, { key, familyId, text, stray: false });
    this.publish();
    void this.keepDraft(key, familyId);
  };

  clearDraft = (key: string, sent: string): void => {
    if (this.draft(key).trim() === sent.trim()) this.setDraft(key, "");
  };

  dismissNotice = async (): Promise<void> => {
    const shown = this.notices;
    this.notices = [];
    this.publish();
    for (const key of shown) await this.outbox.write("notice", key, "", null);
  };

  discardUnreadable = async (key: string): Promise<void> => {
    await this.outbox.write("unreadable", key, "", null);
    this.unreadable = this.unreadable.filter((kept) => kept !== key);
    this.publish();
  };

  typed = (): number =>
    this.captures.size + this.uploads.size + [...this.drafts.values()].filter((draft) => draft.text.trim() !== "").length;

  held = (): Promise<PendingEntry[]> => this.outbox.held();

  wipe(counted: readonly PendingEntry[]): Promise<void> {
    this.close();
    return this.outbox.wipe(counted);
  }

  close(): void {
    this.closed = true;
    this.outbox.close();
    this.listeners.clear();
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
    if (this.closed || this.left) return;
    await this.store.applyChanges(this.scope, {
      notes: changes.notes.map((note) => ({ id: note.id, data: this.codec.encodeNote(note) })),
      notebooks: changes.notebooks.map((notebook) => ({ id: notebook.id, data: this.codec.encodeNotebook(notebook) })),
      removedNoteIds: changes.removedNoteIds,
      removedNotebookIds: changes.removedNotebookIds,
      from: changes.from,
      cursor: changes.cursor,
      reset: changes.reset,
    });
  };

  put = async (note: Note): Promise<void> => {
    if (this.closed || this.left) return;
    await this.store.putNote(this.scope, { id: note.id, data: this.codec.encodeNote(note) });
  };

  add = async (note: Note): Promise<void> => {
    if (this.closed || this.left) return;
    await this.store.addNote(this.scope, { id: note.id, data: this.codec.encodeNote(note) });
  };

  forget = (noteId: string): Promise<void> => this.store.removeNote(this.scope, noteId);

  private async place(row: OutboxRow, first: boolean): Promise<void> {
    const base = row.key.split(COPY)[0] ?? "";
    const keyFor = (taken: boolean) => (first && !taken ? base : `${base}${COPY}${++this.copies}`);
    const claim = (kind: OutboxKind, key: string, data?: string) => this.outbox.claim(row, kind, key, data);

    if (row.kind === "notice") {
      const key = keyFor(true);
      if (await claim("notice", key)) this.notices.push(key);
      return;
    }
    if (row.kind === "draft") {
      const stray = !first || base.startsWith(FORMER) || this.drafts.has(base) || row.familyId !== this.scope.familyId;
      const key = keyFor(stray);
      const kept = await claim("draft", key);
      if (kept) this.drafts.set(key, { key, familyId: kept.familyId, text: kept.data, stray });
      return;
    }
    const capture = row.kind === "capture" ? decodeCapture(row.data) : null;
    if (capture) {
      const known = this.captures.get(capture.clientId);
      const kept = await claim("capture", capture.clientId, known && JSON.stringify(known));
      if (kept) this.captures.set(capture.clientId, known ?? decodeCapture(kept.data) ?? capture);
      return;
    }
    const upload = row.kind === "upload" ? decodeUpload(row.data) : null;
    if (upload) {
      const known = this.uploads.get(upload.id);
      const kept = await claim("upload", upload.id, known && JSON.stringify(known));
      if (kept) this.uploads.set(upload.id, known ?? decodeUpload(kept.data) ?? upload);
      return;
    }
    const edit = row.kind === "edit" ? this.decodeEdit(row.data) : null;
    if (edit) {
      if (this.scope.familyId === "") return;
      if (row.familyId !== this.scope.familyId) {
        if (!first) return;
        const own = await claim("edit", keyFor(true));
        if (own) await this.retire({ ...row, ...own }, keyFor(true));
        return;
      }
      const key = keyFor(this.edits.has(base));
      const kept = await claim("edit", key);
      if (kept) this.edits.set(key, this.decodeEdit(kept.data) ?? edit);
      return;
    }
    const key = keyFor(true);
    if (await claim("unreadable", key)) this.unreadable.push(key);
  }

  private async retire(row: OutboxRow, key: string): Promise<void> {
    const edit = this.decodeEdit(row.data);
    if (!edit) {
      if (await this.outbox.claim(row, "unreadable", key)) this.unreadable.push(key);
      return;
    }
    const text = this.codec.ownText(edit);
    if (text === "") {
      if (await this.outbox.claim(row, "notice", key, "")) this.notices.push(key);
      return;
    }
    const former = `${FORMER}${key}`;
    const kept = await this.outbox.claim(row, "draft", former, text);
    if (kept) this.drafts.set(former, { key: former, familyId: kept.familyId, text, stray: true });
  }

  private async keepDraft(key: string, familyId: string): Promise<void> {
    const text = this.drafts.get(key)?.text ?? "";
    const before = this.unkept.has(key);
    try {
      await this.outbox.write("draft", key, familyId, text.trim() === "" ? null : text);
      this.unkept.delete(key);
    } catch (error) {
      console.warn("[notes] typed text is not on this device yet", error);
      this.unkept.add(key);
    }
    if (this.unkept.has(key) !== before) this.publish();
  }

  private decodeEdit(data: string): PendingEdit | null {
    try {
      return this.codec.decodeEdit(data);
    } catch (error) {
      console.warn("[notes] an unsent edit could not be read and is kept", error);
      return null;
    }
  }

  private async importLegacy(): Promise<void> {
    if (!this.legacy) return;
    try {
      const text = await this.legacy.read(this.scope.userId);
      const found = text === null ? null : readLegacyQueue(text, this.scope.userId);
      if (!found) return;
      for (const note of found.notes) {
        if (this.captures.has(note.clientId)) continue;
        await this.outbox.add("capture", note.clientId, note.familyId ?? "", JSON.stringify(note));
        this.captures.set(note.clientId, note);
      }
      if (found.unreadable !== null) {
        const key = `file${COPY}${++this.copies}`;
        await this.outbox.add("unreadable", key, "", found.unreadable);
        this.unreadable.push(key);
      }
      await this.legacy.remove(this.scope.userId);
    } catch (error) {
      console.warn("[notes] the earlier capture queue was not moved and is kept", error);
    }
  }

  private async deliverAll(deliver: Deliver): Promise<void> {
    for (;;) {
      const item = [...this.captures.values()].find((waiting) => !waiting.rejection);
      if (!item || this.closed) return;
      const refusal =
        item.familyId === this.scope.familyId
          ? await deliver(item)
          : item.familyId
            ? FAMILY_CHANGED
            : FAMILY_UNKNOWN;
      if (refusal !== null) {
        if (!this.captures.has(item.clientId)) continue;
        await this.updateCapture({ ...item, rejection: { reason: refusal, at: Date.now() } }).catch(
          (error: unknown) => console.warn("[notes] a refusal was not recorded", error),
        );
        continue;
      }
      await this.discardCapture(item.clientId).catch((error: unknown) =>
        console.warn("[notes] a sent capture stays on this device and will be sent again", error),
      );
    }
  }

  private async deliverUploads(deliver: DeliverUpload): Promise<void> {
    for (;;) {
      const item = [...this.uploads.values()].find((waiting) => !waiting.rejection);
      if (!item || this.closed) return;
      const refusal =
        item.familyId === this.scope.familyId ? await deliver(item) : item.familyId ? FAMILY_CHANGED : FAMILY_UNKNOWN;
      if (refusal !== null) {
        await this.updateUpload({ ...(this.uploads.get(item.id) ?? item), rejection: { reason: refusal, at: Date.now() } }).catch(
          (error: unknown) => console.warn("[notes] a refused upload was not recorded", error),
        );
        continue;
      }
      await this.discardUpload(item.id).catch((error: unknown) =>
        console.warn("[notes] a sent file stays on this device and will be sent again", error),
      );
    }
  }

  private async updateCapture(item: QueuedNote): Promise<void> {
    this.captures.set(item.clientId, item);
    this.publish();
    await this.outbox.write("capture", item.clientId, item.familyId ?? "", JSON.stringify(item));
  }

  private build(): SessionSnapshot {
    return {
      ready: this.ready,
      member: this.member,
      broken: this.failed,
      unstored: this.unkept.size > 0,
      sending: this.sending !== null,
      edits: this.entries(),
      captures: [...this.captures.values()],
      uploads: [...this.uploads.values()],
      drafts: [...this.drafts.values()],
      unreadable: [...this.unreadable],
      notice: this.notices.length,
    };
  }

  private publish(): void {
    this.current = this.build();
    for (const listener of this.listeners) listener();
  }
}
