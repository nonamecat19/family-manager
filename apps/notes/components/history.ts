import type { Block } from "@fm/sdk/notes/v1/notes_pb";

export const TRASH_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;

export function trashDaysLeft(deletedAt: Date | null, now = Date.now()): number {
  if (!deletedAt) return TRASH_DAYS;
  return Math.max(0, Math.ceil((deletedAt.getTime() + TRASH_DAYS * DAY - now) / DAY));
}

export interface LineChange {
  key: string;
  text: string;
  change: "same" | "added" | "removed" | "changed";
}

type Line = Pick<Block, "id" | "type" | "text" | "checked">;

const TODO = 3;

function shown(line: Line): string {
  if (line.type !== TODO) return line.text;
  return `${line.checked ? "☑" : "☐"} ${line.text}`;
}

export function compareLines(version: readonly Line[], current: readonly Line[]): LineChange[] {
  const now = new Map(current.map((line) => [line.id, line]));
  const then = new Set(version.map((line) => line.id));
  const result: LineChange[] = version.map((line) => {
    const later = now.get(line.id);
    const change = !later ? "removed" : shown(later) === shown(line) ? "same" : "changed";
    return { key: line.id, text: shown(line), change };
  });
  let at = 0;
  for (const line of current) {
    if (then.has(line.id)) {
      at = result.findIndex((entry) => entry.key === line.id) + 1;
      continue;
    }
    result.splice(at, 0, { key: line.id, text: shown(line), change: "added" });
    at += 1;
  }
  return result.filter((entry) => entry.text !== "");
}
