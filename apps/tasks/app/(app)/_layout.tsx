import { Tabs } from "expo-router";
import { hiddenTabOptions, tabIcon } from "@fm/ui";
import { tasksSideBySide } from "@fm/ui/tasks";
import { useWindowDimensions } from "react-native";

import { I18nProvider } from "../../components/i18n/index.tsx";
import { AppGate, FamilySettingsWarmup } from "../../providers/appGate.tsx";
import { TasksShell } from "../../providers/TasksShell.tsx";

export default function AppLayout() {
  const { width } = useWindowDimensions();
  return (
    <I18nProvider>
      <AppGate>
        {({ t, tabScreenOptions, isOnboarding, familyLoaded }) => (
          <>
            {familyLoaded ? <FamilySettingsWarmup /> : null}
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
        )}
      </AppGate>
    </I18nProvider>
  );
}
