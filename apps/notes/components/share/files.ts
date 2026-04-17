import { Directory, File, Paths } from "expo-file-system";

export const SHARING = true;

const MAX_MANIFEST_BYTES = 256 * 1024;
const NAME = /^[0-9a-f-]{36}(-\d\.[a-z]+|\.json)$|^held(\.next)?\.json$|^refused\.json$/;

function root(): Directory {
  return new Directory(Paths.document, "share-inbox");
}

function incoming(): Directory {
  return new Directory(root(), "incoming");
}

function entry(name: string): File {
  if (!NAME.test(name)) throw new Error("not a share inbox file");
  return new File(root(), name);
}

export interface IncomingFile {
  id: string;
  data: string | null;
}

export function readIncoming(): IncomingFile[] {
  const folder = incoming();
  if (!folder.exists) return [];
  const found: IncomingFile[] = [];
  for (const item of folder.list()) {
    if (!(item instanceof File)) continue;
    const id = item.name.replace(/\.json$/, "");
    if (!NAME.test(item.name) || id === item.name) {
      item.delete();
      continue;
    }
    let data: string | null = null;
    try {
      data = (item.size ?? 0) > MAX_MANIFEST_BYTES ? null : item.textSync();
    } catch (error) {
      console.warn("[notes] a shared item could not be read", error);
    }
    found.push({ id, data });
  }
  return found;
}

export function removeIncoming(id: string): void {
  const file = new File(incoming(), `${id}.json`);
  if (NAME.test(file.name) && file.exists) file.delete();
}

export function readHeld(): { current: string | null; next: string | null } {
  const current = entry("held.json");
  const next = entry("held.next.json");
  return { current: current.exists ? current.textSync() : null, next: next.exists ? next.textSync() : null };
}

export async function writeHeld(data: string): Promise<void> {
  const folder = root();
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  const next = entry("held.next.json");
  await next.write(data);
  const current = entry("held.json");
  if (current.exists) current.delete();
  next.move(current);
}

export function takeRefusals(): number {
  const file = entry("refused.json");
  if (!file.exists) return 0;
  let count = 1;
  try {
    const value: unknown = JSON.parse(file.textSync());
    const raw = typeof value === "object" && value !== null ? (value as { count?: unknown }).count : undefined;
    if (typeof raw === "number" && Number.isInteger(raw) && raw > 0) count = Math.min(raw, 999);
  } catch {
    count = 1;
  }
  file.delete();
  return count;
}

export function listFiles(olderThan: number): string[] {
  const folder = root();
  if (!folder.exists) return [];
  return folder
    .list()
    .filter((item): item is File => item instanceof File && (item.modificationTime ?? 0) < olderThan)
    .map((item) => item.name);
}

export function removeFile(name: string): void {
  try {
    const file = new File(root(), name);
    if (!name.includes("/") && file.exists) file.delete();
  } catch (error) {
    console.warn("[notes] a shared file was not removed", error);
  }
}

export function fileUri(name: string): string {
  return entry(name).uri;
}
