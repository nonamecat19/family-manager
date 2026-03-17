import { mealPlanWidgetSnapshot, toISODate, type Clients, type MealPlanWidgetSnapshot } from "@fm/api";
import { decodeAccessClaims, secureTokenStore } from "@fm/auth";
import type { SnapshotJson } from "@fm/widgets";

import { basketKey, ingredientKey, loadBasket } from "../basketState.ts";
import { nativeBasketStore } from "../basketStorage.ts";
import { weekRange } from "../organic/week.ts";

export type MealPlanTileData = MealPlanWidgetSnapshot;

export interface BasketTileData {
  basketKey: string;
  items: { key: string; name: string; amount: string }[];
}

const MAX_BASKET_ITEMS = 40;

async function basketTileData(clients: Clients): Promise<BasketTileData> {
  const tokens = await secureTokenStore.read();
  const claims = decodeAccessClaims(tokens?.accessToken);
  const key = basketKey(claims?.userId, claims?.familyId);
  if (!key) return { basketKey: "", items: [] };
  const items = loadBasket(nativeBasketStore, key)?.items ?? [];
  const { from, to } = weekRange(new Date());
  const { totals } =
    items.length > 0
      ? await clients.recipes.sumIngredients({ items })
      : await clients.recipes.totalIngredients({ fromDate: from, toDate: to });
  return {
    basketKey: key,
    items: totals.slice(0, MAX_BASKET_ITEMS).map((total) => ({
      key: ingredientKey(total),
      name: total.name,
      amount: `${total.totalAmount} ${total.unit}`.trim(),
    })),
  };
}

export async function loadRecipesWidgets(
  clients: Clients,
  widgetIds: readonly string[],
): Promise<Record<string, SnapshotJson>> {
  const loaders: Record<string, () => Promise<unknown>> = {
    RecipesToday: () => mealPlanWidgetSnapshot(clients, toISODate(new Date())),
    RecipesBasket: () => basketTileData(clients),
  };
  const entries = await Promise.all(
    widgetIds.map(async (id) => [id, ((await loaders[id]?.()) ?? null) as SnapshotJson] as const),
  );
  return Object.fromEntries(entries);
}
