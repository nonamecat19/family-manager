import { usePathname } from "expo-router";
import { pageTitle, titleKeyFor, useDocumentTitle, type TitleRoute } from "@fm/ui";

import { useI18n, type StaticTranslationKey } from "./i18n/index.tsx";

const ROUTES: readonly TitleRoute<StaticTranslationKey>[] = [
  [/^\/$/, "titles.home"],
  [/^\/basket$/, "titles.basket"],
  [/^\/approve-device$/, "titles.approveDevice"],
  [/^\/connected-accounts$/, "titles.connectedAccounts"],
  [/^\/cook\/[^/]+$/, "titles.cook"],
  [/^\/favorites$/, "titles.favorites"],
  [/^\/meal-plan$/, "titles.mealPlan"],
  [/^\/onboarding$/, "titles.onboarding"],
  [/^\/preferences$/, "titles.preferences"],
  [/^\/recipe-edit\/[^/]+$/, "titles.recipeEdit"],
  [/^\/recipe\/[^/]+$/, "titles.recipe"],
  [/^\/recipes$/, "titles.recipes"],
  [/^\/search$/, "titles.search"],
  [/^\/settings$/, "titles.settings"],
  [/^\/login$/, "titles.login"],
];

export function useScreenTitle() {
  const { t } = useI18n();
  const key = titleKeyFor(usePathname(), ROUTES);
  useDocumentTitle(pageTitle(key ? t(key) : null, t("titles.app")));
}
