import { appExtra } from "@fm/api/app-extra";
import Constants from "expo-constants";
import { Tabs } from "expo-router";
import { hiddenTabOptions, tabIcon } from "@fm/ui";

import { I18nProvider } from "../../i18n/index.tsx";
import { AppGate } from "../../providers/appGate.tsx";

const extra = appExtra(Constants.expoConfig?.extra, "http://localhost:8083");

export default function AppLayout() {
  return (
    <I18nProvider>
      <AppGate baseUrl={extra.apiBaseUrl} serviceUrls={extra.serviceUrls}>
        {({ t, tabScreenOptions, pendingSuggestions }) => (
        <Tabs screenOptions={tabScreenOptions} backBehavior="history">
          <Tabs.Screen name="index" options={{ tabBarButtonTestID: "tab-home", title: t("tabs.home"), tabBarIcon: tabIcon("squares-four") }} />
          <Tabs.Screen
            name="transactions"
            options={{ tabBarButtonTestID: "tab-transactions", title: t("tabs.transactions"), tabBarIcon: tabIcon("receipt") }}
            listeners={freshOnTabPress("transactions")}
          />
          <Tabs.Screen
            name="add"
            options={{ tabBarButtonTestID: "tab-add", title: t("tabs.add"), tabBarIcon: tabIcon("plus") }}
            listeners={freshOnTabPress("add")}
          />
          <Tabs.Screen
            name="inbox"
            options={{
              tabBarButtonTestID: "tab-inbox",
              title: pendingSuggestions ? `${t("capture.title")} (${pendingSuggestions})` : t("capture.title"),
              tabBarIcon: tabIcon("tray"),
            }}
            listeners={freshOnTabPress("inbox")}
          />
          <Tabs.Screen
            name="accounts"
            options={{ tabBarButtonTestID: "tab-accounts", title: t("tabs.accounts"), tabBarIcon: tabIcon("wallet") }}
          />
          <Tabs.Screen name="settings" options={{ tabBarButtonTestID: "tab-settings", title: t("tabs.you"), tabBarIcon: tabIcon("user") }} />
          <Tabs.Screen name="charts" options={hiddenTabOptions} />
          <Tabs.Screen name="categories" options={hiddenTabOptions} />
          <Tabs.Screen name="household" options={hiddenTabOptions} />
          <Tabs.Screen name="templates" options={hiddenTabOptions} />
          <Tabs.Screen name="recurring" options={hiddenTabOptions} />
          <Tabs.Screen name="investments" options={hiddenTabOptions} />
          <Tabs.Screen name="installments" options={hiddenTabOptions} />
          <Tabs.Screen name="reminders" options={hiddenTabOptions} />
          <Tabs.Screen name="subscriptions" options={hiddenTabOptions} />
          <Tabs.Screen name="widgets" options={hiddenTabOptions} />
          <Tabs.Screen name="connected-accounts" options={hiddenTabOptions} />
          <Tabs.Screen name="approve-device" options={hiddenTabOptions} />
          <Tabs.Screen name="members/spending" options={hiddenTabOptions} />
          <Tabs.Screen name="capture/settings" options={hiddenTabOptions} />
          <Tabs.Screen name="captured" options={hiddenTabOptions} />
          <Tabs.Screen name="onboarding" options={{ ...hiddenTabOptions, tabBarStyle: { display: "none" } }} />
        </Tabs>
        )}
      </AppGate>
    </I18nProvider>
  );
}

function freshOnTabPress(name: string) {
  return ({ navigation }: { navigation: { navigate: (route: string, params: object) => void } }) => ({
    tabPress: (event: { preventDefault: () => void }) => {
      event.preventDefault();
      navigation.navigate(name, {});
    },
  });
}
