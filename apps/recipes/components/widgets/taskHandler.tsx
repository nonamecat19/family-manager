import { registerAndroidWidgets } from "@fm/widgets/android";

import { renderRecipesWidget } from "./android.tsx";
import { recipesWidgetController } from "./runtime.ts";

export function registerRecipesWidgets(): void {
  registerAndroidWidgets({
    controller: recipesWidgetController,
    render: renderRecipesWidget,
  });
}
