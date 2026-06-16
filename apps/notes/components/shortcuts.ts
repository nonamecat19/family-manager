export function isApplePlatform(platform: string): boolean {
  return /mac|iphone|ipad|ipod/i.test(platform);
}

export function shortcutLabel(key: string, apple: boolean): string {
  return apple ? `⌘${key}` : `Ctrl+${key}`;
}

function currentPlatform(): string {
  if (typeof navigator === "undefined") return "";
  const data = (navigator as { userAgentData?: { platform?: string } }).userAgentData;
  return data?.platform || navigator.platform || "";
}

export function shortcut(key: string): string {
  return shortcutLabel(key, isApplePlatform(currentPlatform()));
}

export type DesktopCommand = "palette" | "newNote" | "focus" | "shortcuts" | "leaveFocus";

export interface KeyPress {
  code: string;
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export function desktopCommand(press: KeyPress): DesktopCommand | null {
  if (press.key === "Escape" && !press.ctrlKey && !press.metaKey && !press.altKey && !press.shiftKey) return "leaveFocus";
  if (!(press.ctrlKey || press.metaKey) || press.altKey || press.shiftKey) return null;
  switch (press.code) {
    case "KeyK":
      return "palette";
    case "KeyN":
      return "newNote";
    case "Period":
      return "focus";
    case "Slash":
      return "shortcuts";
    default:
      return null;
  }
}
