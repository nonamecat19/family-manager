export { isApplePlatform, shortcutLabel } from "./keys.ts";

export interface Shortcut {
  key: string;
  run: () => void;
}

export function useShortcuts(_shortcuts: readonly Shortcut[], _enabled = true): void {}
