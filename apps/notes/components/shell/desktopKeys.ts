import { desktopCommand, type DesktopCommand, type KeyPress } from "../shortcuts.ts";

export interface DesktopShortcutHandlers {
  onPalette: () => void;
  onNewNote: () => void;
  onFocus?: () => void;
  onShortcuts?: () => void;
  onLeaveFocus?: () => boolean;
}

export type KeyEvent = KeyPress & { defaultPrevented: boolean; preventDefault: () => void };

interface KeyTarget {
  addEventListener: (type: "keydown", listener: (event: KeyEvent) => void, capture?: boolean) => void;
  removeEventListener: (type: "keydown", listener: (event: KeyEvent) => void, capture?: boolean) => void;
}

const BEFORE_FIELDS: ReadonlySet<DesktopCommand> = new Set(["newNote"]);

function run(command: DesktopCommand, event: KeyEvent, current: DesktopShortcutHandlers) {
  switch (command) {
    case "palette":
      event.preventDefault();
      current.onPalette();
      break;
    case "newNote":
      event.preventDefault();
      current.onNewNote();
      break;
    case "focus":
      if (!current.onFocus) return;
      event.preventDefault();
      current.onFocus();
      break;
    case "shortcuts":
      if (!current.onShortcuts) return;
      event.preventDefault();
      current.onShortcuts();
      break;
    case "leaveFocus":
      if (current.onLeaveFocus?.()) event.preventDefault();
      break;
  }
}

export function bindDesktopKeys(target: KeyTarget, handlers: () => DesktopShortcutHandlers): () => void {
  const listener = (early: boolean) => (event: KeyEvent) => {
    if (event.defaultPrevented) return;
    const command = desktopCommand(event);
    if (command === null || BEFORE_FIELDS.has(command) !== early) return;
    run(command, event, handlers());
  };
  const onCapture = listener(true);
  const onBubble = listener(false);
  target.addEventListener("keydown", onCapture, true);
  target.addEventListener("keydown", onBubble);
  return () => {
    target.removeEventListener("keydown", onCapture, true);
    target.removeEventListener("keydown", onBubble);
  };
}
