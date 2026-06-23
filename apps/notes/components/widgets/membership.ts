import { closedOwner, storeClosedOwner } from "./closed.ts";
import { notesWidgetController } from "./runtime.ts";

export function closeWidgets(owner: string): void {
  storeClosedOwner(owner);
  void notesWidgetController.signOut().catch(() => undefined);
}

export function openWidgets(): void {
  if (closedOwner() === "") return;
  storeClosedOwner("");
  notesWidgetController.invalidate();
  void notesWidgetController.refreshAll().catch(() => undefined);
}
