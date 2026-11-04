import type { NoteStore, PendingEntry } from "./noteStore.ts";
import type { Presence } from "./presence.ts";

export type OutboxKind = "edit" | "capture" | "upload" | "draft" | "notice" | "unreadable";

export interface OutboxRow {
  id: string;
  writer: string;
  kind: string;
  key: string;
  familyId: string;
  data: string;
}

function parse(entry: PendingEntry): OutboxRow {
  const [writer = "", kind = "", ...key] = entry.id.split(":");
  return { ...entry, writer, kind, key: key.join(":") };
}

function newWriter(): string {
  return `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

export class Outbox {
  private static closing: Promise<unknown> = Promise.resolve();
  readonly writer = newWriter();
  private readonly store: NoteStore;
  private readonly userId: string;
  private readonly presence: Presence;
  private tail: Promise<unknown> = Promise.resolve();
  private latest = new Map<string, { familyId: string; data: string | null }>();
  private release: (() => void) | null = null;
  private closed = false;

  constructor(store: NoteStore, userId: string, presence: Presence) {
    this.store = store;
    this.userId = userId;
    this.presence = presence;
  }

  async open(): Promise<void> {
    await Outbox.closing;
    const release = await this.presence.hold(this.writer);
    if (this.closed) release();
    else this.release = release;
  }

  async abandoned(): Promise<OutboxRow[]> {
    const rows = (await this.store.pending(this.userId)).map(parse);
    const live = await this.presence.live();
    return rows.filter((row) => row.writer !== this.writer && !live.has(row.writer));
  }

  claim(row: OutboxRow, kind: OutboxKind, key: string, data?: string): Promise<PendingEntry | null> {
    return this.queued(() => this.store.movePending(this.userId, row.id, this.idOf(kind, key), data));
  }

  write(kind: OutboxKind, key: string, familyId: string, data: string | null): Promise<void> {
    const id = this.idOf(kind, key);
    if (this.closed) {
      return data === null
        ? this.store.removePending(this.userId, [id])
        : Promise.reject(new Error("the local store is not available"));
    }
    this.latest.set(id, { familyId, data });
    return this.queued(() => this.settle(id));
  }

  add(kind: OutboxKind, key: string, familyId: string, data: string): Promise<void> {
    return this.queued(() => this.store.putPending(this.userId, { id: this.idOf(kind, key), familyId, data }));
  }

  async held(): Promise<PendingEntry[]> {
    await this.tail;
    const rows = (await this.store.pending(this.userId)).map(parse);
    const live = await this.presence.live();
    return rows
      .filter((row) => row.kind !== "notice" && (row.writer === this.writer || !live.has(row.writer)))
      .map(({ id, familyId, data }) => ({ id, familyId, data }));
  }

  async wipe(counted: readonly PendingEntry[]): Promise<void> {
    this.close();
    await this.tail;
    await this.store.removeUnchanged(this.userId, counted);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    const ended = this.tail.then(() => this.release?.());
    Outbox.closing = Promise.all([Outbox.closing, ended]);
  }

  private idOf(kind: OutboxKind, key: string): string {
    return `${this.writer}:${kind}:${key}`;
  }

  private queued<T>(work: () => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(new Error("the local store is not available"));
    const run = this.tail.then(work);
    this.tail = run.catch(() => undefined);
    return run;
  }

  private async settle(id: string): Promise<void> {
    const next = this.latest.get(id);
    if (!next) return;
    this.latest.delete(id);
    try {
      if (next.data === null) await this.store.removePending(this.userId, [id]);
      else await this.store.putPending(this.userId, { id, familyId: next.familyId, data: next.data });
    } catch (error) {
      if (!this.latest.has(id)) this.latest.set(id, next);
      throw error;
    }
  }
}
