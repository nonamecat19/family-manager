import type { Shortcut } from "./shortcuts.ts";

export { isApplePlatform, shortcutLabel } from "./keys.ts";
export type { Shortcut };

export function useShortcuts(_shortcuts: readonly Shortcut[], _enabled = true): void {}
