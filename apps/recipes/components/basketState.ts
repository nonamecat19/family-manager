import type { BasketItem } from "@fm/api/recipes";

export const BASKET_KEY_PREFIX = "recipes.basket.v1.";

export interface BasketState {
  items: BasketItem[];
  checked: Record<string, boolean>;
}

export const EMPTY_BASKET: BasketState = { items: [], checked: {} };

export interface BasketStore {
  read(key: string): string | null;
  write(key: string, value: string): void;
  removeByPrefix(prefix: string): void;
}

export function basketKey(userId: string | undefined, familyId: string | undefined): string | null {
  return userId && familyId ? `${BASKET_KEY_PREFIX}${userId}.${familyId}` : null;
}

export function ingredientKey(total: { name: string; unit: string }): string {
  return `${total.name}|${total.unit}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseBasket(raw: string | null): BasketState | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.items) || !isRecord(parsed.checked)) return null;
  return {
    items: parsed.items.filter(
      (item): item is BasketItem =>
        isRecord(item) && typeof item.recipeId === "string" && typeof item.servings === "number",
    ),
    checked: Object.fromEntries(
      Object.entries(parsed.checked).filter((entry): entry is [string, boolean] => entry[1] === true),
    ),
  };
}

export function toggleIngredient(state: BasketState, key: string): BasketState {
  const checked = { ...state.checked };
  if (checked[key]) delete checked[key];
  else checked[key] = true;
  return { ...state, checked };
}

export function loadBasket(store: BasketStore, key: string | null): BasketState | null {
  return key ? parseBasket(store.read(key)) : null;
}

export function updateBasket(
  store: BasketStore,
  key: string | null,
  fallback: BasketState,
  change: (state: BasketState) => BasketState,
): BasketState {
  const next = change(loadBasket(store, key) ?? fallback);
  if (key) store.write(key, JSON.stringify(next));
  return next;
}

export function dropOtherBaskets(store: BasketStore, keep: string | null): void {
  const kept = keep ? store.read(keep) : null;
  store.removeByPrefix(BASKET_KEY_PREFIX);
  if (keep && kept !== null) store.write(keep, kept);
}

export function cleanUpBaskets(
  store: BasketStore,
  status: string,
  userId: string,
  familyId: string,
): void {
  if (status === "anonymous") {
    dropOtherBaskets(store, null);
    return;
  }
  const key = basketKey(userId, familyId);
  if (status === "authenticated" && key) dropOtherBaskets(store, key);
}
