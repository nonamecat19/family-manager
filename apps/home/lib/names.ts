import { DEFAULT_CONTROLLERS } from "./controllers.ts";

export type Slot = 0 | 1;

export const DEFAULT_NAME_KEYS = ["controller.kitchen", "controller.bedroom"] as const;

type TranslateName = (key: (typeof DEFAULT_NAME_KEYS)[Slot]) => string;

export function shownName(slot: Slot, name: string, translate: TranslateName): string {
  return name === DEFAULT_CONTROLLERS[slot].name ? translate(DEFAULT_NAME_KEYS[slot]) : name;
}

export function storedName(slot: Slot, draft: string, translate: TranslateName): string {
  return draft.trim() === translate(DEFAULT_NAME_KEYS[slot]) ? DEFAULT_CONTROLLERS[slot].name : draft;
}
