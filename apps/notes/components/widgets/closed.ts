import { readStoreValue, removeStoreValue, writeStoreValue } from "@fm/widgets";

const CLOSED_KEY = "fm.widget.notes.closedFor";

export function closedOwner(): string {
  return readStoreValue(CLOSED_KEY) ?? "";
}

export function storeClosedOwner(owner: string): void {
  if (owner === "") removeStoreValue(CLOSED_KEY);
  else writeStoreValue(CLOSED_KEY, owner);
}
