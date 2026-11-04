import { ownerFileKey } from "../offline/identity.ts";

export interface ThumbStore {
  find: (path: readonly string[]) => string | null;
  save: (path: readonly string[], url: string) => Promise<string>;
  remove: (path: readonly string[]) => void;
  owners: () => string[];
}

export class ThumbCache {
  private readonly store: ThumbStore;
  private epoch = 0;
  private owner = "";
  private dropped = new Map<string, number>();
  private loading = new Map<string, Promise<string>>();

  constructor(store: ThumbStore) {
    this.store = store;
  }

  get(owner: string, noteId: string, attachmentId: string, link: () => Promise<string>): Promise<string> {
    if (owner === "" || owner !== this.owner || noteId === "" || attachmentId === "") {
      return Promise.reject(new Error("no owner for this file"));
    }
    const path = [ownerFileKey(owner), ownerFileKey(noteId), ownerFileKey(attachmentId)];
    const found = this.store.find(path);
    if (found) return Promise.resolve(found);
    const key = path.join("/");
    const waiting = this.loading.get(key);
    if (waiting) return waiting;
    const epoch = this.epoch;
    const noteKey = path.slice(0, 2).join("/");
    const dropped = this.dropped.get(noteKey) ?? 0;
    const load = (async () => {
      const saved = await this.store.save(path, await link());
      if (this.epoch !== epoch || (this.dropped.get(noteKey) ?? 0) !== dropped) {
        this.remove(path);
        throw new Error("access to this file ended while it loaded");
      }
      return saved;
    })().finally(() => this.loading.delete(key));
    this.loading.set(key, load);
    return load;
  }

  forgetNotes(owner: string, noteIds: readonly string[]): void {
    for (const noteId of noteIds) {
      const path = [ownerFileKey(owner), ownerFileKey(noteId)];
      const key = path.join("/");
      this.dropped.set(key, (this.dropped.get(key) ?? 0) + 1);
      this.remove(path);
    }
  }

  keepOnly(owner: string): void {
    const kept = owner === "" ? "" : ownerFileKey(owner);
    if (owner !== this.owner) this.epoch += 1;
    this.owner = owner;
    for (const found of this.store.owners()) if (found !== kept) this.remove([found]);
  }

  forgetAll(): void {
    this.keepOnly("");
  }

  private remove(path: readonly string[]): void {
    try {
      this.store.remove(path);
    } catch (error) {
      console.warn("[notes] a cached file was not removed", error);
    }
  }
}
