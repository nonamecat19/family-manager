import "../global.css";

import { ApiProvider, isRefreshRejection, usePushRegistration } from "@fm/api";
import { appExtra, authUrlOf } from "@fm/api/app-extra";
import { createSessionRefresher, sessionRedirect } from "@fm/api/session";
import { AuthProvider, secureTokenStore, useAuth } from "@fm/auth";
import { useWidgetSync, type WidgetSessionStatus } from "@fm/widgets";
import { appTheme, BootSplash, ErrorBoundary, ThemeProvider } from "@fm/ui";
import { useAppFonts } from "@fm/ui/fonts";
import Constants from "expo-constants";
import { Slot, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect } from "react";

import { useBootT } from "../components/i18n/index.tsx";
import { tasksWidgetController } from "../components/widgets/runtime.ts";

const extra = appExtra(Constants.expoConfig?.extra, "http://localhost:8088");
const { refresh, revoke } = createSessionRefresher({ authUrl: authUrlOf(extra) });

const theme = { ...appTheme, fieldStyle: "underline" as const };

export default function RootLayout() {
  const fontsLoaded = useAppFonts();
  const bootT = useBootT();

  if (!fontsLoaded) {
    return (
      <ThemeProvider theme={theme}>
        <BootSplash title={bootT("gate.appName")} label={bootT("gate.restoringSession")} />
      </ThemeProvider>
    );
  }

  return (
    <ErrorBoundary
      message={bootT("gate.renderError")}
      retryLabel={bootT("common.tryAgain")}
      onError={(error) => console.error("[tasks] unhandled render error", error)}
    >
      <ThemeProvider theme={theme}>
        <AuthProvider
          store={secureTokenStore}
          refresh={refresh}
          revoke={revoke}
          isRefreshRejection={isRefreshRejection}
        >
          <ApiGate />
          <StatusBar style="dark" />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

function ApiGate() {
  const bootT = useBootT();
  const { status, getAccessToken, sessionGeneration, claims } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  const getToken = useCallback(() => getAccessToken(), [getAccessToken]);
  const familyId = claims?.familyId ?? "";
  const memberId = claims?.userId ?? "";

  useEffect(() => {
    const target = sessionRedirect(status, segments[0]);
    if (target) router.replace(target);
  }, [status, segments, router]);

  if (status === "loading") {
    return <BootSplash title={bootT("gate.appName")} label={bootT("gate.restoringSession")} />;
  }

  return (
    <ApiProvider baseUrl={extra.apiBaseUrl} serviceUrls={extra.serviceUrls} getAccessToken={getToken} sessionGeneration={sessionGeneration} familyId={familyId} memberId={memberId}>
      <PushRegistration />
      <WidgetSync status={status} identity={`${familyId}:${memberId}`} />
      <Slot />
    </ApiProvider>
  );
}

function PushRegistration() {
  usePushRegistration({ app: "tasks" });
  return null;
}

function WidgetSync({ status, identity }: { status: WidgetSessionStatus; identity: string }) {
  useWidgetSync(tasksWidgetController, status, identity);
  return null;
}
