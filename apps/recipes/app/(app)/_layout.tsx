import { toDisplayError, useFamily, useFamilyGateView } from "@fm/api";
import { Code } from "@connectrpc/connect";
import { Tabs, useRouter, useSegments } from "expo-router";
import { hiddenTabOptions, BootSplash, GateMessage, tabIcon, useTabScreenOptions } from "@fm/ui";

import { BasketProvider } from "../../components/basket.tsx";
import { I18nProvider, useI18n } from "../../components/i18n/index.tsx";
import { useScreenTitle } from "../../components/screenTitle.ts";

export default function AppLayout() {
  return (
    <I18nProvider>
      <Gate />
    </I18nProvider>
  );
}

function Gate() {
  const { t } = useI18n();
  useScreenTitle();
  const family = useFamily();
  const router = useRouter();
  const segments = useSegments();
  const isOnboarding = segments[segments.length - 1] === "onboarding";
  const view = useFamilyGateView(family.status, isOnboarding);
  const tabScreenOptions = useTabScreenOptions();

  if (view === "loading") return <BootSplash title={t("kitchen.appName")} label={t("kitchen.settingTheTable")} />;

  if (view === "blocked") {
    const code = (family.error as { code?: Code }).code;
    if (code === Code.FailedPrecondition) {
      return (
        <GateMessage
          title={t("kitchen.noHouseholdTitle")}
          body={t("kitchen.noHouseholdBody")}
          actionTitle={t("kitchen.createHousehold")}
          onAction={() => router.push("/(app)/onboarding")}
        />
      );
    }
    const shown = toDisplayError(family.error, t("common.loadFailed"));
    return (
      <GateMessage
        title={t("kitchen.errorTitle")}
        body={shown.message}
        reference={shown.reference ? t("common.errorReference", { ref: shown.reference }) : undefined}
        actionTitle={t("common.tryAgain")}
        onAction={() => void family.refetch()}
      />
    );
  }

  return (
    <BasketProvider>
      <Tabs screenOptions={tabScreenOptions} backBehavior="history">
        <Tabs.Screen name="index" options={{ tabBarButtonTestID: "tab-home", title: t("tabs.home"), tabBarIcon: tabIcon("home") }} />
        <Tabs.Screen name="recipes" options={{ tabBarButtonTestID: "tab-recipes", title: t("tabs.recipes"), tabBarIcon: tabIcon("book") }} />
        <Tabs.Screen name="meal-plan" options={{ tabBarButtonTestID: "tab-meal-plan", title: t("tabs.plan"), tabBarIcon: tabIcon("plan") }} />
        <Tabs.Screen name="basket" options={{ tabBarButtonTestID: "tab-basket", title: t("tabs.list"), tabBarIcon: tabIcon("cart") }} />
        <Tabs.Screen name="settings" options={{ tabBarButtonTestID: "tab-settings", title: t("tabs.you"), tabBarIcon: tabIcon("user") }} />
        <Tabs.Screen name="favorites" options={hiddenTabOptions} />
        <Tabs.Screen name="preferences" options={hiddenTabOptions} />
        <Tabs.Screen name="connected-accounts" options={hiddenTabOptions} />
        <Tabs.Screen name="approve-device" options={hiddenTabOptions} />
        <Tabs.Screen name="search" options={hiddenTabOptions} />
        <Tabs.Screen name="onboarding" options={{ ...hiddenTabOptions, tabBarStyle: { display: "none" } }} />
        <Tabs.Screen name="recipe/[id]" options={hiddenTabOptions} />
        <Tabs.Screen name="recipe-edit/[id]" options={hiddenTabOptions} />
        <Tabs.Screen name="cook/[id]" options={{ ...hiddenTabOptions, tabBarStyle: { display: "none" } }} />
      </Tabs>
    </BasketProvider>
  );
}
