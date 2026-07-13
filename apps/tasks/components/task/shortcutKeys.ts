export type TaskShortcut = "new" | "done" | "save" | "close";

export interface KeyPress {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  typing: boolean;
  modal: boolean;
}

export function taskShortcut(press: KeyPress): TaskShortcut | undefined {
  if (press.altKey) return undefined;
  const command = press.ctrlKey || press.metaKey;
  if (press.key === "Enter" && command && !press.shiftKey) return "save";
  if (press.modal) return undefined;
  if (press.key === "Escape" && !command && !press.shiftKey) return "close";
  if (command || press.shiftKey || press.typing) return undefined;
  const key = press.key.toLowerCase();
  if (key === "n") return "new";
  if (key === "d") return "done";
  return undefined;
}

interface EditableTarget {
  tagName?: string;
  isContentEditable?: boolean;
}

export function isTyping(target: EditableTarget | null | undefined): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = (target.tagName ?? "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}
