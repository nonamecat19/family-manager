import { useFamilyGate } from "@fm/api";
import { Tabs, useRouter, useSegments } from "expo-router";
import { hiddenTabOptions, BootSplash, GateMessage, tabIcon, useTabScreenOptions } from "@fm/ui";

import { useI18n } from "../../components/i18n/index.tsx";
import { useScreenTitle } from "../../components/screenTitle.ts";
import { BasketProvider } from "../../providers/basket.tsx";

export default function AppLayout() {
  const { t } = useI18n();
  useScreenTitle();
  const router = useRouter();
  const segments = useSegments();
  const gate = useFamilyGate({
    isOnboarding: segments[segments.length - 1] === "onboarding",
    loadFailed: t("common.loadFailed"),
  });
  const tabScreenOptions = useTabScreenOptions();

  if (gate.view === "loading") return <BootSplash title={t("kitchen.appName")} label={t("kitchen.settingTheTable")} />;

  if (gate.view === "noFamily") {
    return (
      <GateMessage
        title={t("kitchen.noHouseholdTitle")}
        body={t("kitchen.noHouseholdBody")}
        actionTitle={t("kitchen.createHousehold")}
        onAction={() => router.push("/(app)/onboarding")}
      />
    );
  }

  if (gate.view === "error") {
    return (
      <GateMessage
        title={t("kitchen.errorTitle")}
        body={gate.error?.message ?? t("common.loadFailed")}
        reference={gate.error?.reference ? t("common.errorReference", { ref: gate.error.reference }) : undefined}
        actionTitle={t("common.tryAgain")}
        onAction={gate.retry}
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
