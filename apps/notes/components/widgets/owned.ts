import type { SnapshotJson, WidgetSnapshot } from "@fm/widgets";

type OwnerReader = () => Promise<string>;

export function ownerOf(claims: { userId: string; familyId: string } | null): string {
  return claims ? `${claims.familyId}:${claims.userId}` : "";
}

export function unlessClosed(owner: string, closedFor: string): string {
  return owner === closedFor ? "" : owner;
}

export async function loadOwned(
  currentOwner: OwnerReader,
  load: () => Promise<Record<string, SnapshotJson>>,
): Promise<Record<string, SnapshotJson>> {
  const owner = await currentOwner();
  if (!owner) throw new Error("no signed-in owner for the widgets");
  const loaded = await load();
  if ((await currentOwner()) !== owner) throw new Error("the signed-in owner changed while widgets loaded");
  return Object.fromEntries(Object.entries(loaded).map(([id, data]) => [id, { owner, data }]));
}

export function withoutRefused(snapshot: WidgetSnapshot | null, ids: readonly string[]): WidgetSnapshot | null {
  const stored = snapshot?.data as {
    owner?: string;
    data?: { notes?: { id: string }[]; list?: { noteId: string } | null } | null;
  } | null | undefined;
  const { notes, list } = stored?.data ?? {};
  if (snapshot && notes?.some(({ id }) => ids.includes(id))) {
    return { ...snapshot, data: { ...stored, data: { notes: notes.filter(({ id }) => !ids.includes(id)) } } };
  }
  if (snapshot && list && ids.includes(list.noteId)) {
    return { ...snapshot, data: { ...stored, data: { list: null } } };
  }
  return null;
}

export function dropRefused(
  widgetIds: readonly string[],
  ids: readonly string[],
  read: (widgetId: string) => WidgetSnapshot | null,
  write: (widgetId: string, snapshot: WidgetSnapshot) => void,
): boolean {
  let changed = false;
  for (const widgetId of widgetIds) {
    const left = withoutRefused(read(widgetId), ids);
    if (!left) continue;
    write(widgetId, left);
    changed = true;
  }
  return changed;
}

export function snapshotFor(snapshot: WidgetSnapshot | null, owner: string): WidgetSnapshot | null {
  if (!owner) return snapshot ? { ...snapshot, state: "signedOut", data: null } : null;
  if (snapshot?.state !== "ok") return snapshot;
  const stored = snapshot.data as { owner?: string; data?: SnapshotJson } | null;
  return stored?.owner === owner ? { ...snapshot, data: stored.data ?? null } : null;
}
