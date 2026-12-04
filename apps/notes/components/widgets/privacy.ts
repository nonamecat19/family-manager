import { readStoreValue, writeStoreValue } from "@fm/widgets";

const HIDE_CONTENT_KEY = "fm.widget.notes.hideContent";

export function isContentHidden(): boolean {
  return readStoreValue(HIDE_CONTENT_KEY) === "1";
}

export function storeContentHidden(hidden: boolean): void {
  writeStoreValue(HIDE_CONTENT_KEY, hidden ? "1" : "0");
}
