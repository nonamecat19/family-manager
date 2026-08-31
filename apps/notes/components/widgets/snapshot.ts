import { noteWidgetSnapshot, type Clients, type NoteSnapshotItem } from "@fm/api";
import type { SnapshotJson } from "@fm/widgets";

export interface NotesTileData {
  notes: Pick<NoteSnapshotItem, "id" | "title" | "preview">[];
}

function tileData(items: NoteSnapshotItem[]): SnapshotJson {
  return {
    notes: items.map(({ id, title, preview }) => ({ id, title, preview })),
  };
}

export async function loadNotesWidgets(
  clients: Clients,
  widgetIds: readonly string[],
): Promise<Record<string, SnapshotJson>> {
  const { recent, starred } = await noteWidgetSnapshot(clients);
  const byId: Record<string, SnapshotJson> = {
    NotesRecent: tileData(recent),
    NotesStarred: tileData(starred),
    NotesNew: tileData([]),
  };
  return Object.fromEntries(widgetIds.map((id) => [id, byId[id] ?? null]));
}
