import { noteWidgetSnapshot, type Clients, type NoteSnapshotItem } from "@fm/api";
import { checklistWidgetSnapshot } from "@fm/api/note-widgets";
import type { SnapshotJson } from "@fm/widgets";

import { withoutText } from "./content.ts";
import { loadOwned } from "./owned.ts";
import { isContentHidden } from "./privacy.ts";
import { currentOwner } from "./session.ts";

function tileData(items: NoteSnapshotItem[]): SnapshotJson {
  return {
    notes: items.map(({ id, title, preview }) => ({ id, title, preview })),
  };
}

export function loadNotesWidgets(
  clients: Clients,
  widgetIds: readonly string[],
): Promise<Record<string, SnapshotJson>> {
  return loadOwned(currentOwner, async () => {
    const [{ recent, starred }, list] = await Promise.all([
      noteWidgetSnapshot(clients),
      checklistWidgetSnapshot(clients),
    ]);
    const hidden = isContentHidden();
    const byId: Record<string, SnapshotJson> = {
      NotesRecent: tileData(hidden ? [] : recent),
      NotesStarred: tileData(hidden ? [] : starred),
      NotesChecklist: { list: hidden ? withoutText(list) : list },
      NotesNew: tileData([]),
    };
    return Object.fromEntries(widgetIds.map((id) => [id, byId[id] ?? null]));
  });
}
