import { readSnapshot } from "@fm/widgets";
import { registerAndroidWidgets } from "@fm/widgets/android";

import { EMPTY_BASKET, toggleIngredient, updateBasket } from "../basketState.ts";
import { nativeBasketStore } from "../basketStorage.ts";
import { renderRecipesWidget, TICK_ACTION } from "./android.tsx";
import { recipesWidgetController } from "./runtime.ts";
import type { BasketTileData } from "./snapshot.ts";

export function registerRecipesWidgets(): void {
  registerAndroidWidgets({
    controller: recipesWidgetController,
    render: renderRecipesWidget,
    actions: {
      [TICK_ACTION]: async ({ itemKey }, widgetId) => {
        const snapshot = readSnapshot(widgetId);
        if (!itemKey || snapshot?.state !== "ok") return;
        const { basketKey } = snapshot.data as unknown as BasketTileData;
        if (!basketKey) return;
        updateBasket(nativeBasketStore, basketKey, EMPTY_BASKET, (state) => toggleIngredient(state, itemKey));
      },
    },
  });
}
