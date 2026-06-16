import type { Block, Note } from "@fm/sdk/notes/v1/notes_pb";

import { bucket } from "../i18n/format.ts";

export const HOME_FILTERS = ["all", "mine", "shared", "starred", "inbox"] as const;

export type HomeFilterKey = (typeof HOME_FILTERS)[number];

export interface HomeQuery {
  starredOnly?: boolean;
  sharedOnly?: boolean;
  inboxOnly?: boolean;
  notebookId?: string;
}

export function homeQuery(filter: HomeFilterKey, notebookId = ""): HomeQuery {
  const base = notebookId === "" ? {} : { notebookId };
  switch (filter) {
    case "shared":
      return { ...base, sharedOnly: true };
    case "starred":
      return { ...base, starredOnly: true };
    case "inbox":
      return notebookId === "" ? { inboxOnly: true } : base;
    default:
      return base;
  }
}

export type Recency = "today" | "week" | "older";

export interface HomeGroup<N> {
  key: Recency;
  notes: N[];
}

export interface HomeArrangement<N> {
  pinned: N[];
  groups: HomeGroup<N>[];
}

type Listed = Pick<Note, "id" | "ownerUserId" | "updatedAt">;

export function arrangeHome<N extends Listed>(
  notes: readonly N[],
  starred: readonly N[],
  filter: HomeFilterKey,
  userId: string,
  now = Date.now(),
): HomeArrangement<N> {
  const mineOnly = (list: readonly N[]) => (filter === "mine" ? list.filter((note) => note.ownerUserId === userId) : [...list]);
  const pinned = filter === "all" || filter === "mine" ? mineOnly(starred) : [];
  const pinnedIds = new Set(pinned.map((note) => note.id));
  const rest = mineOnly(notes).filter((note) => !pinnedIds.has(note.id));
  const buckets: Record<Recency, N[]> = { today: [], week: [], older: [] };
  for (const note of rest) buckets[bucket(note.updatedAt, now)].push(note);
  const groups = (["today", "week", "older"] as const)
    .map((key) => ({ key, notes: buckets[key] }))
    .filter((group) => group.notes.length > 0);
  return { pinned, groups };
}

export interface CaptureDraft {
  title: string;
  blocks: Pick<Block, "type" | "text" | "checked">[];
}

export interface CaptureKinds {
  paragraph: Block["type"];
  todo: Block["type"];
}

export function draftCapture(
  typed: string,
  checklist: boolean,
  kinds: CaptureKinds,
  titleLimit: number,
  checklistTitle: string,
): CaptureDraft | null {
  const lines = typed
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  if (lines.length === 0) return null;
  if (checklist) {
    return {
      title: checklistTitle,
      blocks: lines.map((text) => ({ type: kinds.todo, text, checked: false })),
    };
  }
  const [first = "", ...others] = lines;
  const chars = Array.from(first);
  const title = chars.slice(0, titleLimit).join("");
  const overflow = chars.slice(titleLimit).join("").trim();
  const body = [overflow, ...others].filter((line) => line !== "").join("\n");
  return { title, blocks: [{ type: kinds.paragraph, text: body, checked: false }] };
}

export type AudienceKind = "me" | "family" | "people";

export interface CaptureAudienceFacts {
  kind: AudienceKind;
  names: string[];
}

interface Grant {
  subject: number;
  memberUserId: string;
}

const MEMBER = 1;
const FAMILY = 2;

export function captureAudience(
  grants: readonly Grant[],
  nameOf: (userId: string) => string,
  userId: string,
  ownerUserId = "",
): CaptureAudienceFacts {
  if (grants.some((grant) => grant.subject === FAMILY)) return { kind: "family", names: [] };
  const people = grants.filter((grant) => grant.subject === MEMBER).map((grant) => grant.memberUserId);
  const others = [ownerUserId, ...people].filter((id) => id !== "" && id !== userId);
  if (others.length === 0) return { kind: "me", names: [] };
  return { kind: "people", names: [...new Set(others.map(nameOf).filter((name) => name !== ""))] };
}
