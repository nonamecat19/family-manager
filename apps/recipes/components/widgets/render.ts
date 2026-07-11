import { buildTile, readSnapshot, widgetRoute, type SnapshotJson, type TileContent } from "@fm/widgets";
import { renderTile } from "@fm/widgets/android";
import type { WidgetInfo } from "react-native-android-widget";

import { headlessI18n } from "../i18n/index.tsx";
import { loadBasket } from "../basketState.ts";
import { nativeBasketStore } from "../basketStorage.ts";
import { localizeAmount } from "../organic/scale.ts";
import { recipeLink, recipesWidgets } from "./declarations.ts";
import type { BasketTileData, MealPlanTileData } from "./snapshot.ts";

type WidgetTranslate = Awaited<ReturnType<typeof headlessI18n>>["t"];

export const TICK_ACTION = "FM_TICK_INGREDIENT";

function mealPlanContent(data: MealPlanTileData): TileContent {
  return {
    rows: data.entries.map((entry) => ({
      key: entry.entryId,
      title: entry.title,
      uri: recipeLink(entry.recipeId),
    })),
  };
}

function basketContent(
  data: BasketTileData,
  t: WidgetTranslate,
  formatNumber: Awaited<ReturnType<typeof headlessI18n>>["format"]["number"],
): TileContent {
  const checked = loadBasket(nativeBasketStore, data.basketKey)?.checked ?? {};
  const ordered = [...data.items].sort((a, b) => Number(checked[a.key] ?? false) - Number(checked[b.key] ?? false));
  return {
    rows: ordered.map((item) => ({
      key: item.key,
      title: checked[item.key] ? `✓ ${item.name}` : item.name,
      detail: localizeAmount(item.amount, formatNumber) || undefined,
      button: {
        label: checked[item.key] ? "↺" : t("widgets.tickOff"),
        action: TICK_ACTION,
        data: { itemKey: item.key },
      },
    })),
  };
}

export async function renderRecipesWidget(widgetId: string, info: WidgetInfo) {
  const { t, format } = await headlessI18n();
  const basket = widgetId === "RecipesBasket";
  const model = buildTile({
    title: t(basket ? "widgets.basket" : "widgets.todaysMeals"),
    uri: widgetRoute(recipesWidgets, widgetId) ?? `${recipesWidgets.scheme}://`,
    snapshot: readSnapshot(widgetId),
    labels: {
      signIn: t("widgets.signIn"),
      errorTitle: t("widgets.errorTitle"),
      retry: t("widgets.retry"),
      emptyTitle: t("widgets.emptyTitle"),
      emptyBody: t("widgets.emptyBody"),
      updatedAt: (time) => t("widgets.updatedAt", { time }),
    },
    content: (data: SnapshotJson) =>
      basket
        ? basketContent(data as unknown as BasketTileData, t, format.number)
        : mealPlanContent(data as unknown as MealPlanTileData),
  });
  return renderTile(model, info);
}
