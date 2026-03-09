export const SNAPSHOT_VERSION = 1;

export type SnapshotState = "ok" | "error" | "signedOut";

export type SnapshotJson =
  | string
  | number
  | boolean
  | null
  | SnapshotJson[]
  | { [key: string]: SnapshotJson };

export interface WidgetSnapshot<T extends SnapshotJson = SnapshotJson> {
  version: typeof SNAPSHOT_VERSION;
  widgetId: string;
  state: SnapshotState;
  refreshedAt: string;
  data: T | null;
}

const STATES: readonly SnapshotState[] = ["ok", "error", "signedOut"];

export function okSnapshot<T extends SnapshotJson>(
  widgetId: string,
  data: T,
  now: Date = new Date(),
): WidgetSnapshot<T> {
  return {
    version: SNAPSHOT_VERSION,
    widgetId,
    state: "ok",
    refreshedAt: now.toISOString(),
    data,
  };
}

export function errorSnapshot(
  widgetId: string,
  now: Date = new Date(),
): WidgetSnapshot {
  return {
    version: SNAPSHOT_VERSION,
    widgetId,
    state: "error",
    refreshedAt: now.toISOString(),
    data: null,
  };
}

export function signedOutSnapshot(
  widgetId: string,
  now: Date = new Date(),
): WidgetSnapshot {
  return {
    version: SNAPSHOT_VERSION,
    widgetId,
    state: "signedOut",
    refreshedAt: now.toISOString(),
    data: null,
  };
}

export function serializeSnapshot(snapshot: WidgetSnapshot): string {
  return JSON.stringify(snapshot);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseSnapshot(
  raw: string | null | undefined,
): WidgetSnapshot | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  if (parsed.version !== SNAPSHOT_VERSION) return null;
  if (typeof parsed.widgetId !== "string" || parsed.widgetId === "") return null;
  if (!STATES.includes(parsed.state as SnapshotState)) return null;
  if (typeof parsed.refreshedAt !== "string") return null;
  if (Number.isNaN(Date.parse(parsed.refreshedAt))) return null;
  if (!("data" in parsed)) return null;
  const state = parsed.state as SnapshotState;
  if (state !== "ok" && parsed.data !== null) return null;
  return {
    version: SNAPSHOT_VERSION,
    widgetId: parsed.widgetId,
    state,
    refreshedAt: parsed.refreshedAt,
    data: parsed.data as SnapshotJson | null,
  };
}
