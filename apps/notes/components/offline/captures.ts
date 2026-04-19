import type { Block } from "@fm/sdk/notes/v1/notes_pb";

export const FAMILY_CHANGED = "family_changed";
export const FAMILY_UNKNOWN = "family_unknown";

export interface QueueRejection {
  reason: string;
  at: number;
}

export interface QueuedNote {
  clientId: string;
  notebookId: string;
  title: string;
  blocks: Block[];
  capturedAt: number;
  familyId?: string;
  rejection?: QueueRejection;
}

const LEGACY_VERSION = 2;

function isQueuedNote(value: unknown): value is QueuedNote {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<QueuedNote>;
  return (
    typeof candidate.clientId === "string" &&
    candidate.clientId !== "" &&
    typeof candidate.title === "string" &&
    Array.isArray(candidate.blocks)
  );
}

export function decodeCapture(data: string): QueuedNote | null {
  try {
    const value: unknown = JSON.parse(data);
    return isQueuedNote(value) ? value : null;
  } catch {
    return null;
  }
}

export function readLegacyQueue(
  text: string,
  ownerId: string,
): { notes: QueuedNote[]; unreadable: string | null } | null {
  let file: { version?: unknown; ownerId?: unknown; notes?: unknown } | null;
  try {
    file = JSON.parse(text);
  } catch {
    return { notes: [], unreadable: text };
  }
  if (file?.version !== LEGACY_VERSION || file.ownerId !== ownerId || !Array.isArray(file.notes)) return null;
  const damaged = file.notes.filter((note) => !isQueuedNote(note));
  return {
    notes: file.notes.filter(isQueuedNote),
    unreadable: damaged.length > 0 ? JSON.stringify(damaged) : null,
  };
}

export function newClientId(): string {
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}
