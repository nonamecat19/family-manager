import { mealPlanWidgetSnapshot, toISODate, type Clients, type MealPlanWidgetSnapshot } from "@fm/api";
import type { SnapshotJson } from "@fm/widgets";

export type MealPlanTileData = MealPlanWidgetSnapshot;

export async function loadRecipesWidgets(
  clients: Clients,
  widgetIds: readonly string[],
): Promise<Record<string, SnapshotJson>> {
  const today = await mealPlanWidgetSnapshot(clients, toISODate(new Date()));
  return Object.fromEntries(
    widgetIds.map((id) => [id, today as unknown as SnapshotJson]),
  );
}
