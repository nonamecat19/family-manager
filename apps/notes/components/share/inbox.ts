export const MANIFEST_VERSION = 1;
export const MAX_TEXT = 20_000;
export const MAX_SUBJECT = 500;
export const MAX_NAME = 120;
export const MAX_LINK = 2_048;
export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const HELD_LIMIT = 20;
export const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
export const ARRIVAL_MS = 24 * 60 * 60 * 1000;

export const INBOX_FULL = "inbox_full";
export const TOO_LARGE = "too_large";
export const UNSUPPORTED = "unsupported_type";
export const UNREADABLE = "unreadable";
export const TOO_MANY = "too_many";
export const PHOTO_FAILED = "photo_failed";

const REASONS = new Set([INBOX_FULL, TOO_LARGE, UNSUPPORTED, UNREADABLE, TOO_MANY]);

export const PHOTO_TYPES: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heic",
  "image/gif": "gif",
};

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface SharedPhoto {
  file: string;
  type: string;
  size: number;
  name: string;
}

export interface IncomingShare {
  id: string;
  receivedAt: number;
  text: string;
  subject: string;
  shortened: boolean;
  photos: SharedPhoto[];
  refused: string[];
}

export interface SavedShare {
  familyId: string;
  notebookId: string;
  title: string;
  body: string;
  clientId: string;
  rejection?: string;
}

export interface HeldShare extends IncomingShare {
  ownerId: string;
  saved?: SavedShare;
}

export interface Viewer {
  userId: string;
  familyId: string;
}

function text(value: unknown, limit: number): string | null {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string" || value.length > limit) return null;
  return value;
}

function photo(value: unknown, id: string, index: number): SharedPhoto | null {
  if (typeof value !== "object" || value === null) return null;
  const item = value as Record<string, unknown>;
  const type = typeof item.type === "string" ? item.type.toLowerCase() : "";
  const extension = PHOTO_TYPES[type];
  if (!extension) return null;
  if (item.file !== `${id}-${index}.${extension}`) return null;
  if (typeof item.size !== "number" || !Number.isInteger(item.size) || item.size <= 0 || item.size > MAX_FILE_BYTES) {
    return null;
  }
  const name = text(item.name, 10_000);
  return { file: item.file, type, size: item.size, name: cleanName(name ?? "") };
}

export function cleanName(name: string): string {
  const flat = Array.from(name.replace(/[\p{Cc}/\\]/gu, " ").replace(/\s+/g, " ").trim());
  return flat.slice(0, MAX_NAME).join("");
}

export function parseManifest(data: string): IncomingShare | null {
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const manifest = value as Record<string, unknown>;
  if (manifest.version !== MANIFEST_VERSION) return null;
  const id = manifest.id;
  if (typeof id !== "string" || !ID.test(id)) return null;
  const receivedAt = manifest.receivedAt;
  if (typeof receivedAt !== "number" || !Number.isFinite(receivedAt) || receivedAt <= 0) return null;
  const body = text(manifest.text, MAX_TEXT);
  const subject = text(manifest.subject, MAX_SUBJECT);
  if (body === null || subject === null) return null;
  const files = manifest.files ?? [];
  if (!Array.isArray(files) || files.length > MAX_FILES) return null;
  const photos: SharedPhoto[] = [];
  for (const [index, entry] of files.entries()) {
    const parsed = photo(entry, id, index);
    if (!parsed) return null;
    photos.push(parsed);
  }
  const refusedList = manifest.refused ?? [];
  if (!Array.isArray(refusedList) || refusedList.length > 50) return null;
  const refused = refusedList.map((reason) => (typeof reason === "string" && REASONS.has(reason) ? reason : UNREADABLE));
  return {
    id,
    receivedAt,
    text: body,
    subject: subject.replace(/\p{Cc}/gu, " ").trim(),
    shortened: manifest.shortened === true,
    photos,
    refused,
  };
}

export function isEmptyShare(share: IncomingShare): boolean {
  return share.text.trim() === "" && share.subject === "" && share.photos.length === 0;
}

export function sharedFiles(share: IncomingShare): string[] {
  return share.photos.map((item) => item.file);
}

export interface Admitted {
  held: HeldShare[];
  refused: IncomingShare[];
}

export function admit(
  held: readonly HeldShare[],
  incoming: readonly IncomingShare[],
  ownerId: string,
  now: number,
): Admitted {
  const next = [...held];
  const refused: IncomingShare[] = [];
  const known = new Set(held.map((item) => item.id));
  const ordered = [...incoming].sort((a, b) => a.receivedAt - b.receivedAt);
  for (const share of ordered) {
    if (known.has(share.id)) {
      refused.push(share);
      continue;
    }
    const stale = now - share.receivedAt > ARRIVAL_MS;
    if (ownerId === "" || stale || isEmptyShare(share) || next.length >= HELD_LIMIT) {
      refused.push(share);
      continue;
    }
    known.add(share.id);
    next.push({ ...share, ownerId });
  }
  return { held: next, refused };
}

export function visibleTo(held: readonly HeldShare[], viewer: Viewer): HeldShare[] {
  if (viewer.userId === "") return [];
  return held.filter(
    (item) => item.ownerId === viewer.userId && (!item.saved || item.saved.familyId === viewer.familyId),
  );
}

export function waiting(held: readonly HeldShare[], viewer: Viewer): HeldShare[] {
  return visibleTo(held, viewer).filter((item) => !item.saved);
}

export function deliverable(held: readonly HeldShare[], viewer: Viewer): HeldShare[] {
  if (viewer.familyId === "") return [];
  return visibleTo(held, viewer).filter((item) => item.saved && !item.saved.rejection);
}

export function expire(held: readonly HeldShare[], now: number): { held: HeldShare[]; gone: HeldShare[] } {
  const keep: HeldShare[] = [];
  const gone: HeldShare[] = [];
  for (const item of held) (now - item.receivedAt > KEEP_MS ? gone : keep).push(item);
  return { held: keep, gone };
}

export function save(
  held: readonly HeldShare[],
  id: string,
  viewer: Viewer,
  choice: Omit<SavedShare, "familyId" | "rejection">,
): HeldShare[] {
  if (viewer.userId === "" || viewer.familyId === "") throw new Error("nobody is signed in to a family");
  return held.map((item) => {
    if (item.id !== id) return item;
    if (item.ownerId !== viewer.userId) throw new Error("this shared item belongs to another account");
    if (item.saved) throw new Error("this shared item is already saved");
    return { ...item, saved: { ...choice, familyId: viewer.familyId } };
  });
}

export function refuse(held: readonly HeldShare[], id: string, reason: string): HeldShare[] {
  return held.map((item) => (item.id === id && item.saved ? { ...item, saved: { ...item.saved, rejection: reason } } : item));
}

export function remove(held: readonly HeldShare[], id: string, viewer: Viewer): { held: HeldShare[]; gone: HeldShare | null } {
  const found = held.find((item) => item.id === id && item.ownerId === viewer.userId) ?? null;
  return { held: found ? held.filter((item) => item !== found) : [...held], gone: found };
}

export function ownedBy(held: readonly HeldShare[], userId: string): { held: HeldShare[]; gone: HeldShare[] } {
  const keep: HeldShare[] = [];
  const gone: HeldShare[] = [];
  for (const item of held) (userId !== "" && item.ownerId === userId ? gone : keep).push(item);
  return { held: keep, gone };
}

export function orphans(files: readonly string[], held: readonly HeldShare[], incoming: readonly string[]): string[] {
  const kept = new Set<string>(["held.json", "held.next.json", "refused.json"]);
  for (const item of held) for (const file of sharedFiles(item)) kept.add(file);
  const pending = new Set(incoming);
  return files.filter((file) => {
    if (kept.has(file)) return false;
    const id = file.slice(0, 36);
    return !pending.has(id);
  });
}

export function parseHeld(data: string | null): HeldShare[] | null {
  if (data === null || data === "") return [];
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (!Array.isArray(value)) return null;
  const held: HeldShare[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) continue;
    const raw = entry as Record<string, unknown>;
    if (typeof raw.ownerId !== "string" || raw.ownerId === "") continue;
    const share = parseManifest(JSON.stringify({ ...raw, version: MANIFEST_VERSION, files: raw.photos }));
    if (!share) continue;
    const saved = parseSaved(raw.saved);
    if (saved === null) continue;
    held.push({ ...share, ownerId: raw.ownerId, ...(saved ? { saved } : {}) });
  }
  return held;
}

function parseSaved(value: unknown): SavedShare | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  const fields = ["familyId", "notebookId", "title", "body", "clientId"] as const;
  if (fields.some((field) => typeof raw[field] !== "string")) return null;
  if (raw.familyId === "" || raw.clientId === "") return null;
  const saved: SavedShare = {
    familyId: raw.familyId as string,
    notebookId: raw.notebookId as string,
    title: raw.title as string,
    body: raw.body as string,
    clientId: raw.clientId as string,
  };
  if (typeof raw.rejection === "string") saved.rejection = raw.rejection;
  return saved;
}

export interface ScanOutcome {
  arrived: number;
  refused: number;
}

export function opensShareScreen(outcome: ScanOutcome, first: boolean, waitingCount: number, onShareScreen: boolean): boolean {
  if (onShareScreen) return false;
  return outcome.arrived > 0 || outcome.refused > 0 || (first && waitingCount > 0);
}

export function linkOf(value: string): string | null {
  const candidate = value.trim();
  if (candidate.length > MAX_LINK || /\s/.test(candidate)) return null;
  if (!/^https?:\/\//i.test(candidate)) return null;
  try {
    const url = new URL(candidate);
    return url.hostname === "" ? null : candidate;
  } catch {
    return null;
  }
}

export function hostOf(link: string): string {
  try {
    return new URL(link).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export interface ShareDraft {
  title: string;
  body: string;
}

export function draftOf(share: IncomingShare, titleLimit: number): ShareDraft {
  const body = share.text.trim();
  const firstLine = body.split("\n")[0]?.trim() ?? "";
  const link = linkOf(body);
  const named = share.subject || (link ? hostOf(link) : firstLine);
  const title = Array.from(named).slice(0, titleLimit).join("");
  return { title, body: body === title ? "" : body };
}
