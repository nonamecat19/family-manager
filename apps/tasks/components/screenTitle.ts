import { usePathname } from "expo-router";
import { pageTitle, titleKeyFor, useDocumentTitle, type TitleRoute } from "@fm/ui";

import { useI18n, type StaticTranslationKey } from "./i18n/index.tsx";

const ROUTES: readonly TitleRoute<StaticTranslationKey>[] = [
  [/^\/$/, "titles.tasks"],
  [/^\/birthdays$/, "titles.birthdays"],
  [/^\/birthdays\/new$/, "titles.birthdayNew"],
  [/^\/onboarding$/, "titles.onboarding"],
  [/^\/settings$/, "titles.settings"],
  [/^\/tasks\/new$/, "titles.taskNew"],
  [/^\/tasks\/[^/]+$/, "titles.task"],
  [/^\/login$/, "titles.login"],
];

export function useScreenTitle() {
  const { t } = useI18n();
  const key = titleKeyFor(usePathname(), ROUTES);
  useDocumentTitle(pageTitle(key ? t(key) : null, t("titles.app")));
}
