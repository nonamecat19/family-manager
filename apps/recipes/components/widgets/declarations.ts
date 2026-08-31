import { declareWidgets, type WidgetSet } from "@fm/widgets";

import config from "./widgets.json";

export const recipesWidgets = declareWidgets(config as WidgetSet);

export const recipesWidgetIds = recipesWidgets.widgets.map((widget) => widget.id);

export function recipeLink(recipeId: string): string {
  return `${recipesWidgets.scheme}://recipe/${encodeURIComponent(recipeId)}`;
}
