import { useEffect, useRef } from "react";
import { Platform } from "react-native";

export { isApplePlatform, shortcutLabel } from "./keys.ts";

export interface Shortcut {
  key: string;
  run: () => void;
}

export function useShortcuts(shortcuts: readonly Shortcut[], enabled = true): void {
  const latest = useRef(shortcuts);
  latest.current = shortcuts;
  useEffect(() => {
    if (Platform.OS !== "web" || !enabled || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      const match = latest.current.find((shortcut) => shortcut.key.toLowerCase() === key);
      if (!match) return;
      event.preventDefault();
      match.run();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}
