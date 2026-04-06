import { useEffect, useRef } from "react";
import { Platform } from "react-native";

import { listenForCapture } from "./captureShortcut.ts";
import { bindDesktopKeys, type DesktopShortcutHandlers } from "./desktopKeys.ts";

export type { DesktopShortcutHandlers } from "./desktopKeys.ts";

export function useDesktopShortcuts(handlers: DesktopShortcutHandlers) {
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => {
    if (Platform.OS !== "web") return;
    return bindDesktopKeys(window, () => latest.current);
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
