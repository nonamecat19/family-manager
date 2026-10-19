import { usePathname } from "expo-router";
import { pageTitle, titleKeyFor, useDocumentTitle, type TitleRoute } from "@fm/ui";

import { useI18n, type StaticTranslationKey } from "@/components/i18n";

const ROUTES: readonly TitleRoute<StaticTranslationKey>[] = [
  [/^\/$/, "titles.home"],
  [/^\/accounts$/, "titles.accounts"],
  [/^\/add$/, "titles.add"],
  [/^\/approve-device$/, "titles.approveDevice"],
  [/^\/captured$/, "titles.captured"],
  [/^\/capture\/settings$/, "titles.captureSettings"],
  [/^\/categories$/, "titles.categories"],
  [/^\/charts$/, "titles.charts"],
  [/^\/connected-accounts$/, "titles.connectedAccounts"],
  [/^\/household$/, "titles.household"],
  [/^\/inbox$/, "titles.inbox"],
  [/^\/installments$/, "titles.installments"],
  [/^\/investments$/, "titles.investments"],
  [/^\/members\/spending$/, "titles.memberSpending"],
  [/^\/onboarding$/, "titles.onboarding"],
  [/^\/recurring$/, "titles.recurring"],
  [/^\/reminders$/, "titles.reminders"],
  [/^\/settings$/, "titles.settings"],
  [/^\/subscriptions$/, "titles.subscriptions"],
  [/^\/templates$/, "titles.templates"],
  [/^\/transactions$/, "titles.transactions"],
  [/^\/widgets$/, "titles.widgets"],
  [/^\/login$/, "titles.login"],
];

export function useScreenTitle() {
  const { t } = useI18n();
  const key = titleKeyFor(usePathname(), ROUTES);
  useDocumentTitle(pageTitle(key ? t(key) : null, t("titles.app")));
}
