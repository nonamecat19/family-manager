import { usePathname } from "expo-router";
import { pageTitle, titleKeyFor, useDocumentTitle, type TitleRoute } from "@fm/ui/notes-app";

import { useI18n, type TranslationKey } from "./i18n/index.ts";

const ROUTES: readonly TitleRoute<TranslationKey>[] = [
  [/^\/$/, "titles.notes"],
  [/^\/archive$/, "titles.archive"],
  [/^\/capture$/, "titles.notes"],
  [/^\/approve-device$/, "titles.approveDevice"],
  [/^\/connected-accounts$/, "titles.connectedAccounts"],
  [/^\/history\/[^/]+$/, "titles.history"],
  [/^\/notebook\/[^/]+$/, "titles.notebook"],
  [/^\/note\/[^/]+$/, "titles.note"],
  [/^\/onboarding$/, "titles.onboarding"],
  [/^\/search$/, "titles.search"],
  [/^\/settings$/, "titles.settings"],
  [/^\/shared$/, "titles.shared"],
  [/^\/share$/, "titles.share"],
  [/^\/templates$/, "titles.templates"],
  [/^\/trash$/, "titles.trash"],
  [/^\/login$/, "titles.login"],
];

export function useScreenTitle() {
  const { t } = useI18n();
  const key = titleKeyFor(usePathname(), ROUTES);
  useDocumentTitle(pageTitle(key ? t(key) : null, t("titles.app")));
}
