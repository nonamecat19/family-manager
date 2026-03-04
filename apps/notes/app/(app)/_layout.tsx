import { hiddenTabOptions, tabIcon, useTabScreenOptions } from "@fm/ui/notes-app";
import { Tabs } from "expo-router";

import { I18nProvider } from "../../components/i18n/index.ts";
import { FamilyGateProvider } from "../../providers/NotesShell.tsx";

export default function AppLayout() {
  const tabScreenOptions = useTabScreenOptions();
  return (
    <I18nProvider>
      <FamilyGateProvider
        tabs={(t) => (
          <Tabs screenOptions={tabScreenOptions} backBehavior="history">
            <Tabs.Screen name="index" options={{ tabBarButtonTestID: "tab-home", title: t("tabs.notes"), tabBarIcon: tabIcon("notebook") }} />
            <Tabs.Screen name="search" options={{ tabBarButtonTestID: "tab-search", title: t("tabs.search"), tabBarIcon: tabIcon("magnifying-glass") }} />
            <Tabs.Screen name="shared" options={{ tabBarButtonTestID: "tab-shared", title: t("tabs.shared"), tabBarIcon: tabIcon("users-three") }} />
            <Tabs.Screen name="settings" options={{ tabBarButtonTestID: "tab-settings", title: t("tabs.settings"), tabBarIcon: tabIcon("gear-six") }} />
            <Tabs.Screen name="onboarding" options={{ ...hiddenTabOptions, tabBarStyle: { display: "none" } }} />
            <Tabs.Screen name="connected-accounts" options={hiddenTabOptions} />
            <Tabs.Screen name="approve-device" options={hiddenTabOptions} />
            <Tabs.Screen name="notebook/[id]" options={hiddenTabOptions} />
            <Tabs.Screen name="archive" options={hiddenTabOptions} />
            <Tabs.Screen name="trash" options={hiddenTabOptions} />
            <Tabs.Screen name="templates" options={hiddenTabOptions} />
            <Tabs.Screen name="share" options={hiddenTabOptions} />
            <Tabs.Screen name="history/[id]" options={hiddenTabOptions} />
            <Tabs.Screen name="capture" options={hiddenTabOptions} />
            <Tabs.Screen name="note/[id]" options={{ ...hiddenTabOptions, tabBarStyle: { display: "none" } }} />
          </Tabs>
        )}
      />
    </I18nProvider>
  );
}
