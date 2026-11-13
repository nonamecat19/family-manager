import { sameMarks, type RichText, type Selection } from "./marks.ts";

export interface HistoryEntry {
  rich: RichText;
  selection: Selection;
}

export type EditKind = "type" | "delete" | "format" | "paste" | "other";

export const HISTORY_LIMIT = 100;
export const GROUP_WINDOW_MS = 1000;

export class RichHistory {
  private past: HistoryEntry[] = [];
  private future: HistoryEntry[] = [];
  private lastKind: EditKind | null = null;
  private lastAt = 0;
  private lastBreak = false;

  constructor(private readonly now: () => number = Date.now) {}

  record(before: HistoryEntry, kind: EditKind, typed = ""): void {
    const at = this.now();
    const grouped =
      (kind === "type" || kind === "delete") &&
      this.lastKind === kind &&
      at - this.lastAt < GROUP_WINDOW_MS &&
      !/\s/u.test(typed) &&
      !this.lastBreak &&
      this.past.length > 0;
    if (!grouped) {
      const top = this.past[this.past.length - 1];
      if (!top || !sameEntry(top.rich, before.rich)) this.past.push(before);
      if (this.past.length > HISTORY_LIMIT) this.past.shift();
    }
    this.future = [];
    this.lastKind = kind;
    this.lastAt = at;
    this.lastBreak = /\s/u.test(typed);
  }

  undo(current: HistoryEntry): HistoryEntry | null {
    const previous = this.past.pop();
    if (!previous) return null;
    this.future.push(current);
    this.lastKind = null;
    return previous;
  }

  redo(current: HistoryEntry): HistoryEntry | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(current);
    this.lastKind = null;
    return next;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  clear(): void {
    this.past = [];
    this.future = [];
    this.lastKind = null;
  }
}

function sameEntry(left: RichText, right: RichText): boolean {
  return left.text === right.text && sameMarks(left.marks, right.marks);
}
