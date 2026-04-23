import { createClients, toDisplayError, useFamily, useFamilyGateView } from "@fm/api";
import { usePendingSuggestionsCount } from "@fm/api/capture";
import { getInstallId, useAuth } from "@fm/auth";
import { Code } from "@connectrpc/connect";
import Constants from "expo-constants";
import { AppState } from "react-native";
import { Tabs, useRouter, useSegments } from "expo-router";
import { useCallback, useEffect, useRef } from "react";
import { hiddenTabOptions, GateMessage, Screen, tabIcon, useTabScreenOptions } from "@fm/ui";

import { I18nProvider, useI18n } from "../../components/i18n/index.tsx";
import { flushNativeCaptureQueue } from "../../components/capture/uploader.ts";
import { useScreenTitle } from "../../components/screenTitle.ts";

const extra = Constants.expoConfig?.extra as
  | { apiBaseUrl?: string; serviceUrls?: Record<string, string> }
  | undefined;
const API_BASE_URL = extra?.apiBaseUrl ?? "http://localhost:8083";
const SERVICE_URLS = extra?.serviceUrls;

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
  const pendingSuggestions = usePendingSuggestionsCount();
  const router = useRouter();
  const segments = useSegments();
  const isOnboarding = segments[segments.length - 1] === "onboarding";
  const view = useFamilyGateView(family.status, isOnboarding);

  useCaptureUploadOnForeground();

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
          title: pendingSuggestions.data
            ? `${t("capture.title")} (${pendingSuggestions.data})`
            : t("capture.title"),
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
  );
}

function useCaptureUploadOnForeground() {
  const { claims, getAccessToken } = useAuth();
  const inFlight = useRef<Promise<void> | null>(null);
  const flush = useCallback(async () => {
    if (inFlight.current) return inFlight.current;
    const ownerId = claims?.userId;
    if (!ownerId) return;
    const work = (async () => {
      try {
        await flushNativeCaptureQueue({
          nativeQueue: await import("../../modules/notification-listener/index.ts"),
          ownerId,
          deviceId: await getInstallId(),
          getAccessToken,
          createCaptureClient: (token) =>
            createClients({
              baseUrl: API_BASE_URL,
              serviceUrls: SERVICE_URLS,
              getAccessToken: async () => token,
            }).capture,
          scheduleRetry: (delay) => {
            setTimeout(() => void flush(), delay);
          },
        });
      } catch {
        return;
      }
    })();
    inFlight.current = work;
    try {
      await work;
    } finally {
      inFlight.current = null;
    }
  }, [claims?.userId, getAccessToken]);

  useEffect(() => {
    if (AppState.currentState === "active") void flush();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void flush();
    });
    return () => subscription.remove();
  }, [flush]);
}

function freshOnTabPress(name: string) {
  return ({ navigation }: { navigation: { navigate: (route: string, params: object) => void } }) => ({
    tabPress: (event: { preventDefault: () => void }) => {
      event.preventDefault();
      navigation.navigate(name, {});
    },
  });
}
