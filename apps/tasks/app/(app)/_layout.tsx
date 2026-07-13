import { toDisplayError, useFamily, useFamilyGateView } from "@fm/api";
import { useFamilySettings } from "@fm/api/tasks";
import { Code } from "@connectrpc/connect";
import { Tabs, useRouter, useSegments } from "expo-router";
import { hiddenTabOptions, GateMessage, Screen, tabIcon, useTabScreenOptions } from "@fm/ui";
import { tasksSideBySide } from "@fm/ui/tasks";
import { useWindowDimensions } from "react-native";

import { I18nProvider, useI18n } from "../../components/i18n/index.tsx";
import { useScreenTitle } from "../../components/screenTitle.ts";
import { useTaskShortcuts } from "../../components/task/shortcuts.ts";
import { TasksShell } from "../../providers/TasksShell.tsx";

export default function AppLayout() {
  return (
    <I18nProvider>
      <Gate />
    </I18nProvider>
  );
}

function Gate() {
  const { t } = useI18n();
  const tabScreenOptions = useTabScreenOptions();
  useScreenTitle();
  const family = useFamily();
  const router = useRouter();
  const segments = useSegments();
  const isOnboarding = segments[segments.length - 1] === "onboarding";
  const view = useFamilyGateView(family.status, isOnboarding);
  const { width } = useWindowDimensions();
  const creating = segments[segments.length - 1] === "new";
  useTaskShortcuts({ new: () => router.push("/tasks/new") }, view === "navigator" && !isOnboarding && !creating);

  if (view === "loading") {
    return (
      <Screen>
        <GateMessage title={t("gate.appName")} body={t("gate.preparing")} />
      </Screen>
    );
  }

  if (view === "blocked") {
    const code = (family.error as { code?: Code }).code;
    if (code === Code.FailedPrecondition) {
      return (
        <Screen>
          <GateMessage
            title={t("gate.noHouseholdTitle")}
            body={t("gate.noHouseholdBody")}
            actionTitle={t("gate.createHousehold")}
            onAction={() => router.push("/(app)/onboarding")}
          />
        </Screen>
      );
    }

    const shown = toDisplayError(family.error, t("common.loadFailed"));
    return (
      <Screen>
        <GateMessage
          title={t("gate.errorTitle")}
          body={shown.message}
          reference={shown.reference ? t("common.errorReference", { ref: shown.reference }) : undefined}
          actionTitle={t("common.tryAgain")}
          onAction={() => void family.refetch()}
        />
      </Screen>
    );
  }

  return (
    <>
      {family.status === "success" ? <FamilySettingsWarmup /> : null}
      {tasksSideBySide(width) && !isOnboarding ? (
        <TasksShell />
      ) : (
        <Tabs screenOptions={tabScreenOptions} backBehavior="history">
          <Tabs.Screen name="index" options={{ tabBarButtonTestID: "tab-home", title: t("app.tasks"), tabBarIcon: tabIcon("circle") }} />
          <Tabs.Screen name="birthdays" options={{ tabBarButtonTestID: "tab-birthdays", title: t("app.birthdays"), tabBarIcon: tabIcon("heart") }} />
          <Tabs.Screen name="settings" options={{ tabBarButtonTestID: "tab-settings", title: t("app.settings"), tabBarIcon: tabIcon("sliders-horizontal") }} />
          <Tabs.Screen name="tasks/new" options={hiddenTabOptions} />
          <Tabs.Screen name="tasks/[id]" options={hiddenTabOptions} />
          <Tabs.Screen name="birthdays/new" options={hiddenTabOptions} />
          <Tabs.Screen name="onboarding" options={{ ...hiddenTabOptions, tabBarStyle: { display: "none" } }} />
        </Tabs>
      )}
    </>
  );
}

function FamilySettingsWarmup() {
  useFamilySettings();
  return null;
}