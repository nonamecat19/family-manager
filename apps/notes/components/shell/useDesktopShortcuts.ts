import { useEffect, useRef } from "react";
import { Platform } from "react-native";

import { desktopCommand } from "../shortcuts.ts";
import { listenForCapture } from "./captureShortcut.ts";

export interface DesktopShortcutHandlers {
  onPalette: () => void;
  onNewNote: () => void;
  onFocus?: () => void;
  onShortcuts?: () => void;
  onLeaveFocus?: () => boolean;
}

export function useDesktopShortcuts(handlers: DesktopShortcutHandlers) {
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const current = latest.current;
      switch (desktopCommand(event)) {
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
        default:
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

export function useCaptureShortcut(onCapture: () => void) {
  const latest = useRef(onCapture);
  useEffect(() => {
    latest.current = onCapture;
  });
  useEffect(() => {
    if (Platform.OS !== "web") return;
    return listenForCapture(globalThis, () => latest.current());
  }, []);
}
