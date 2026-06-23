import { readSnapshot, serializeSnapshot, snapshotKey, writeStoreValue } from "@fm/widgets";

import { closedOwner, storeClosedOwner } from "./closed.ts";
import { withoutRefused } from "./owned.ts";
import { notesWidgetController } from "./runtime.ts";

export function reloadWidgets(): void {
  notesWidgetController.invalidate();
  void notesWidgetController.refreshAll().catch(() => undefined);
}

export function dropFromWidgets(ids: readonly string[]): void {
  for (const widgetId of notesWidgetController.widgetIds) {
    const left = withoutRefused(readSnapshot(widgetId), ids);
    if (left) writeStoreValue(snapshotKey(widgetId), serializeSnapshot(left));
  }
  reloadWidgets();
}

export function closeWidgets(owner: string): void {
  storeClosedOwner(owner);
  void notesWidgetController.signOut().catch(() => undefined);
}

export function openWidgets(): void {
  if (closedOwner() === "") return;
  storeClosedOwner("");
  reloadWidgets();
}
