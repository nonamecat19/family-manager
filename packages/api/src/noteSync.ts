import { create } from "@bufbuild/protobuf";
import { Code } from "@connectrpc/connect";
import { BlockSchema, type Block, type NoteConflict, type NoteOp } from "@fm/sdk/notes/v1/notes_pb";

import {
  TITLE_FIELD,
  applyOps,
  diffNote,
  mergeNote,
  settleNote,
  snapshotOf,
  titleFits,
  type MergedNote,
  type NoteSnapshot,
} from "./noteOps.ts";
import type { PendingEdit } from "./noteJournal.ts";

export const SAVE_DEBOUNCE_MS = 800;
export const TYPING_HOLD_MS = 5000;
const RETRY_DELAYS_MS = [2000, 5000, 15000, 30000];
const BATCH_LIMIT = 500;
const STORE_WAIT_MS = 2000;

export type NoteSyncState = "clean" | "dirty" | "saving" | "saved" | "error";

export type SyncedNote = NoteSnapshot & { version: bigint };

export interface NoteSyncView {
  title: string;
  blocks: Block[];
  state: NoteSyncState;
  touched: boolean;
  focusKey: string | null;
  jump: { key: string; nonce: number } | null;
  rejected: string | null;
  unstored: boolean;
}

export interface NoteSyncDeps<Saved extends SyncedNote> {
  send: (ops: NoteOp[]) => Promise<{ note?: Saved; conflicts: readonly NoteConflict[] }>;
  nextId: () => string;
  onSaved?: (note: Saved) => void;
  noteId?: string;
  store?: (edit: PendingEdit | null) => Promise<void>;
  restored?: PendingEdit;
  now?: () => number;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}

function pristine(block: Block): boolean {
  return block.type === 1 && block.text === "" && !block.checked;
}

export class NoteSync<Saved extends SyncedNote = SyncedNote> {
  private deps: NoteSyncDeps<Saved>;
  private base: NoteSnapshot;
  private draft: NoteSnapshot;
  private queue: NoteOp[] = [];
  private sending: Promise<void> | null = null;
  private remote: Saved;
  private deferred = false;
  private failed = false;
  private failures = 0;
  private saved = false;
  private touched = false;
  private disposed = false;
  private timer: unknown = null;
  private focused: string | null = null;
  private typed = new Map<string, number>();
  private keys = new Map<string, string>();
  private placeholder = "";
  private rekeyed = 0;
  private jump: NoteSyncView["jump"] = null;
  private listeners = new Set<() => void>();
  private current: NoteSyncView;
  private rejected: string | null = null;
  private journaled = false;
  private recorded: unknown[] = [];
  private written: Promise<void> = Promise.resolve();
  private unstored = false;

  constructor(note: Saved, deps: NoteSyncDeps<Saved>) {
    this.deps = deps;
    this.remote = note;
    this.base = snapshotOf(note);
    this.draft = this.filled(snapshotOf(note));
    const restored = deps.restored;
    if (restored) this.restore(note, restored);
    this.current = this.build();
    if (!restored) return;
    if (note.version > restored.version) this.receive(note);
    if (!this.rejected) this.schedule(SAVE_DEBOUNCE_MS);
  }

  revert(): void {
    if (this.disposed) return;
    this.stopTimer();
    this.base = snapshotOf(this.remote);
    this.queue = [];
    this.draft = this.filled(snapshotOf(this.remote));
    this.failed = false;
    this.rejected = null;
    this.deferred = false;
    this.publish();
  }

  refuse(reason: string): void {
    if (this.disposed || !this.pending) return;
    this.stopTimer();
    this.failed = true;
    this.rejected = reason;
    this.publish();
  }

  allow(canEdit: boolean): void {
    if (this.disposed || (this.rejected !== Code[Code.NotFound] && this.rejected !== Code[Code.PermissionDenied])) return;
    this.rejected = canEdit ? null : Code[Code.PermissionDenied];
    this.failed = !canEdit;
    this.publish();
    if (canEdit) this.schedule(SAVE_DEBOUNCE_MS);
  }

  unsent(): PendingEdit | null {
    if (this.queue.length === 0 && this.changes().length === 0 && titleFits(this.draft.title)) return null;
    return {
      noteId: this.deps.noteId ?? "",
      version: this.remote.version,
      base: this.base,
      queue: this.queue,
      draft: this.draft,
      placeholder: this.placeholder,
      rejected: this.rejected ?? undefined,
    };
  }

  stored(): Promise<void> {
    return this.written;
  }

  private restore(note: Saved, edit: PendingEdit): void {
    this.remote = { ...note, ...snapshotOf(edit.base), version: edit.version };
    this.base = snapshotOf(edit.base);
    this.queue = [...edit.queue];
    this.placeholder = edit.placeholder;
    this.draft = this.filled(snapshotOf(edit.draft));
    this.rejected = edit.rejected ?? null;
    this.failed = this.rejected !== null;
    this.touched = true;
    this.journaled = true;
    this.recorded = [this.base, this.queue, this.draft, this.rejected];
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly view = (): NoteSyncView => this.current;

  keyOf(blockId: string): string {
    return this.keys.get(blockId) ?? blockId;
  }

  get pending(): boolean {
    return (
      this.sending !== null ||
      this.queue.length > 0 ||
      this.changes().length > 0 ||
      !titleFits(this.draft.title)
    );
  }

  setTitle(title: string): void {
    if (title === this.draft.title) return;
    this.typed.set(TITLE_FIELD, this.time());
    this.draft = { ...this.draft, title };
    this.edited();
  }

  setBlocks(blocks: Block[]): void {
    const before = new Map(this.draft.blocks.map((block) => [block.id, block]));
    for (const block of blocks) {
      if (before.get(block.id)?.text !== block.text) this.typed.set(block.id, this.time());
    }
    this.draft = this.filled({ ...this.draft, blocks: [...blocks] });
    this.edited();
  }

  focus(blockId: string | null): void {
    if (blockId === this.focused) return;
    this.focused = blockId;
    if (this.deferred && this.sending === null && this.queue.length === 0) this.apply(this.remote);
    this.publish();
  }

  receive(note: Saved): void {
    if (this.disposed || note.version < this.remote.version) return;
    if (note.version === this.remote.version && !this.deferred) return;
    if (this.sending !== null || this.queue.length > 0) return;
    this.apply(note);
    this.publish();
    if (!this.rejected && this.changes().length > 0) this.schedule(SAVE_DEBOUNCE_MS);
  }

  flush(): Promise<void> {
    this.stopTimer();
    if (this.disposed) return Promise.resolve();
    if (this.sending) return this.sending;
    this.queue = [...this.queue, ...this.changes()];
    if (this.queue.length === 0) return Promise.resolve();
    const sent = this.queue.slice(0, BATCH_LIMIT);
    if (sent.some(({ op }) => op.case === "insertBlock" && op.value.block?.id === this.placeholder)) {
      this.placeholder = "";
    }
    this.sending = this.transmit(sent);
    this.publish();
    return this.sending;
  }

  async drain(): Promise<void> {
    for (;;) {
      await this.flush();
      if (!this.pending) return;
      const idle = this.sending === null && this.queue.length === 0 && this.changes().length === 0;
      if (this.disposed || this.failed || idle) throw new Error("the note holds unsent changes");
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stopTimer();
    this.listeners.clear();
  }

  private async transmit(sent: NoteOp[]): Promise<void> {
    await Promise.resolve();
    if (this.deps.store) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const limit = new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          this.noteStored(true);
          resolve();
        }, STORE_WAIT_MS);
      });
      await Promise.race([this.written, limit]);
      clearTimeout(timer);
      if (this.disposed) return;
    }
    try {
      const response = await this.deps.send(sent);
      if (this.disposed) return;
      if (!response.note) throw new Error("the response holds no note");
      this.queue = [];
      this.failed = false;
      this.rejected = null;
      this.failures = 0;
      this.saved = true;
      this.settle(sent, response.note, response.conflicts);
      this.sending = null;
      this.deps.onSaved?.(response.note);
      this.publish();
      if (this.changes().length > 0) this.schedule(SAVE_DEBOUNCE_MS);
    } catch (error) {
      if (this.disposed) return;
      this.sending = null;
      this.failed = true;
      const code = (error as { code?: Code }).code;
      if (this.rejected === Code[Code.NotFound]) {
        this.publish();
        return;
      }
      if (code === Code.InvalidArgument) {
        this.queue = [];
        this.rejected = Code[code];
      } else if (code === Code.NotFound || code === Code.PermissionDenied) {
        this.rejected = Code[code];
      } else {
        const delay = RETRY_DELAYS_MS[Math.min(this.failures, RETRY_DELAYS_MS.length - 1)] ?? 30000;
        this.failures += 1;
        this.schedule(delay);
      }
      this.publish();
    }
  }

  private held(): string | null {
    if (this.focused === null) return null;
    const at = this.typed.get(this.focused);
    return at !== undefined && this.time() - at < TYPING_HOLD_MS ? this.focused : null;
  }

  private apply(note: Saved): void {
    this.remote = note;
    const merged = mergeNote(this.base, this.sendable(), note, this.held());
    this.adopt(merged, note);
  }

  private settle(sent: NoteOp[], note: Saved, conflicts: readonly NoteConflict[]): void {
    this.remote = note;
    const settled = settleNote(this.base, sent, this.sendable(), note, conflicts, this.held());
    for (const [from, to] of settled.moved) {
      this.keys.set(to, this.keyOf(from));
      this.keys.set(from, `${from}~${++this.rekeyed}`);
      const at = this.typed.get(from);
      if (at !== undefined) this.typed.set(to, at);
      this.typed.delete(from);
      if (this.focused === from) this.focused = to;
    }
    if (settled.titleCopy !== null && this.focused === TITLE_FIELD) {
      this.focused = settled.titleCopy;
      this.typed.set(settled.titleCopy, this.typed.get(TITLE_FIELD) ?? 0);
      this.jump = { key: this.keyOf(settled.titleCopy), nonce: (this.jump?.nonce ?? 0) + 1 };
    }
    this.adopt(settled, note);
  }

  private adopt(merged: MergedNote, note: Saved): void {
    const held = this.held();
    this.base = merged.base;
    this.draft = this.filled(merged.draft);
    this.deferred =
      held !== null &&
      (held === TITLE_FIELD
        ? this.draft.title.trim() !== note.title.trim()
        : this.differsAt(held, note));
  }

  private differsAt(id: string, note: Saved): boolean {
    const mine = this.draft.blocks.find((block) => block.id === id);
    const theirs = note.blocks.find((block) => block.id === id);
    return mine?.text !== theirs?.text || mine?.type !== theirs?.type;
  }

  private filled(snapshot: NoteSnapshot): NoteSnapshot {
    const known = new Set(this.base.blocks.map((block) => block.id));
    let blocks = snapshot.blocks;
    const spare = blocks.find((block) => block.id === this.placeholder);
    if (
      spare &&
      blocks.length > 1 &&
      pristine(spare) &&
      !known.has(spare.id) &&
      this.focused !== spare.id &&
      blocks.every((block) => block === spare || known.has(block.id))
    ) {
      blocks = blocks.filter((block) => block !== spare);
    }
    if (blocks.length === 0) {
      if (this.placeholder === "" || known.has(this.placeholder)) this.placeholder = this.deps.nextId();
      blocks = [create(BlockSchema, { id: this.placeholder, type: 1 })];
    }
    return { ...snapshot, blocks };
  }

  private sendable(): NoteSnapshot {
    const [only, ...rest] = this.draft.blocks;
    const spare =
      only !== undefined &&
      rest.length === 0 &&
      only.id === this.placeholder &&
      pristine(only) &&
      !this.base.blocks.some((block) => block.id === only.id);
    return spare ? { ...this.draft, blocks: [] } : this.draft;
  }

  private changes(): NoteOp[] {
    return diffNote(applyOps(this.base, this.queue), this.sendable(), this.deps.nextId);
  }

  private edited(): void {
    this.touched = true;
    this.failed = false;
    this.rejected = null;
    this.publish();
    this.schedule(SAVE_DEBOUNCE_MS);
  }

  private schedule(ms: number): void {
    if (this.disposed) return;
    this.stopTimer();
    const set = this.deps.setTimer ?? ((run, delay) => setTimeout(run, delay));
    this.timer = set(() => {
      this.timer = null;
      void this.flush();
    }, ms);
  }

  private stopTimer(): void {
    if (this.timer === null) return;
    const clear = this.deps.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
    clear(this.timer);
    this.timer = null;
  }

  private time(): number {
    return this.deps.now?.() ?? Date.now();
  }

  private build(): NoteSyncView {
    const dirty = this.sending === null && (this.queue.length > 0 || this.changes().length > 0);
    const state: NoteSyncState = this.sending
      ? "saving"
      : this.failed || !titleFits(this.draft.title)
        ? "error"
        : dirty
          ? "dirty"
          : this.saved
            ? "saved"
            : "clean";
    return {
      title: this.draft.title,
      blocks: this.draft.blocks,
      state,
      touched: this.touched,
      focusKey: this.focused === null || this.focused === TITLE_FIELD ? null : this.keyOf(this.focused),
      jump: this.jump,
      rejected: this.rejected,
      unstored: this.unstored,
    };
  }

  private publish(): void {
    this.record();
    this.notify();
  }

  private notify(): void {
    this.current = this.build();
    for (const listener of this.listeners) listener();
  }

  private record(): void {
    const store = this.deps.store;
    if (!store || this.disposed) return;
    const state = [this.base, this.queue, this.draft, this.rejected];
    if (!this.unstored && state.every((part, index) => part === this.recorded[index])) return;
    const edit = this.unsent();
    if (!edit && !this.journaled) return;
    this.recorded = state;
    this.journaled = edit !== null;
    this.written = store(edit).then(
      () => this.noteStored(false),
      () => this.noteStored(true),
    );
  }

  private noteStored(failed: boolean): void {
    if (this.disposed || failed === this.unstored) return;
    this.unstored = failed;
    this.notify();
  }
}

interface Held {
  sync: { pending: boolean; flush: () => Promise<void>; dispose: () => void; subscribe: (listener: () => void) => () => void };
  holders: number;
  watching: boolean;
}

const registry = new WeakMap<object, Map<string, Held>>();

export function acquireNoteSync<T extends Held["sync"]>(owner: object, noteId: string, make: () => T): T {
  let notes = registry.get(owner);
  if (!notes) {
    notes = new Map();
    registry.set(owner, notes);
  }
  let entry = notes.get(noteId);
  if (!entry) {
    entry = { sync: make(), holders: 0, watching: false };
    notes.set(noteId, entry);
  }
  entry.holders += 1;
  return entry.sync as T;
}

export function releaseNoteSync(owner: object, noteId: string): void {
  const notes = registry.get(owner);
  const entry = notes?.get(noteId);
  if (!notes || !entry) return;
  entry.holders -= 1;
  if (entry.holders > 0) return;
  const retire = () => {
    if (entry.holders > 0 || entry.sync.pending || notes.get(noteId) !== entry) return;
    notes.delete(noteId);
    entry.sync.dispose();
  };
  void entry.sync.flush();
  if (!entry.watching) {
    entry.watching = true;
    entry.sync.subscribe(retire);
  }
  retire();
}

export function peekNoteSync<T extends Held["sync"]>(owner: object, noteId: string): T | undefined {
  return registry.get(owner)?.get(noteId)?.sync as T | undefined;
}

export function noteSyncsOf<T extends Held["sync"]>(owner: object, noteId: string): Map<string, T> {
  const found = [...(registry.get(owner) ?? [])].filter(([key]) => key === noteId || key.startsWith(`${noteId}~`));
  return new Map(found.map(([key, entry]) => [key, entry.sync as T]));
}

export function pendingNoteSyncs(owner: object): string[] {
  return [...(registry.get(owner) ?? [])].filter(([, entry]) => entry.sync.pending).map(([noteId]) => noteId);
}

export function disposeNoteSyncs(owner: object): void {
  for (const entry of registry.get(owner)?.values() ?? []) entry.sync.dispose();
  registry.delete(owner);
}
