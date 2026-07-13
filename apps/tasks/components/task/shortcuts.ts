import { useEffect, useRef } from "react";
import { Platform } from "react-native";

import { isTyping, taskShortcut, type TaskShortcut } from "./shortcutKeys.ts";

type EditableTarget = Parameters<typeof isTyping>[0];

export function pressSave(): void {
  if (typeof document === "undefined") return;
  const scope = document.querySelector('[role="dialog"][aria-modal="true"]') ?? document;
  const buttons = Array.from(scope.querySelectorAll<HTMLElement>('[data-testid="task-save"]'));
  buttons.find((button) => button.getClientRects().length > 0)?.click();
}

export function useTaskShortcuts(handlers: Partial<Record<TaskShortcut, () => void>>, enabled = true): void {
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => {
    if (Platform.OS !== "web" || !enabled || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return;
      const shortcut = taskShortcut({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        typing: isTyping(event.target as EditableTarget | null),
        modal: document.querySelector('[role="dialog"][aria-modal="true"]') !== null,
      });
      const run = shortcut ? latest.current[shortcut] : undefined;
      if (!run) return;
      event.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}
