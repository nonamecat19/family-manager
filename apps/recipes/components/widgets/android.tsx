import { buildTile, readSnapshot, widgetRoute, type SnapshotJson, type TileContent } from "@fm/widgets";
import { Tile } from "@fm/widgets/android";
import type { WidgetInfo } from "react-native-android-widget";

import { recipeLink, recipesWidgets } from "./declarations.ts";
import type { MealPlanTileData } from "./snapshot.ts";
import { widgetTranslator } from "./strings.ts";

function content(data: MealPlanTileData): TileContent {
  return {
    rows: data.entries.map((entry) => ({
      key: entry.entryId,
      title: entry.title,
      uri: recipeLink(entry.recipeId),
    })),
  };
}

export async function renderRecipesWidget(widgetId: string, info: WidgetInfo) {
  const t = await widgetTranslator();
  const model = buildTile({
    title: t("widgets.todaysMeals"),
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
    content: (data: SnapshotJson) => content(data as unknown as MealPlanTileData),
  });
  return <Tile model={model} height={info.height} />;
}
