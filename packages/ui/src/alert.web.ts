import type { AlertButton } from "react-native";

interface BrowserDialogs {
  alert: (text: string) => void;
  confirm: (text: string) => boolean;
}

function dialogs(): BrowserDialogs | null {
  const host = (globalThis as { window?: Partial<BrowserDialogs> }).window;
  if (!host || typeof host.alert !== "function" || typeof host.confirm !== "function") return null;
  return host as BrowserDialogs;
}

export function showAlert(title: string, message?: string, buttons: AlertButton[] = []): void {
  const browser = dialogs();
  if (!browser) return;
  const text = message ? `${title}\n\n${message}` : title;
  const cancel = buttons.find((button) => button.style === "cancel");
  const actions = buttons.filter((button) => button.style !== "cancel");
  const action = actions[0];
  if (!action) {
    browser.alert(text);
    cancel?.onPress?.();
    return;
  }
  if (!cancel && actions.length === 1 && action.style !== "destructive") {
    browser.alert(text);
    action.onPress?.();
    return;
  }
  if (browser.confirm(text)) action.onPress?.();
  else cancel?.onPress?.();
}
