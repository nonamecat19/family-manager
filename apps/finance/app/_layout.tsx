import "../global.css";

import { ApiProvider, isRefreshRejection, usePushRegistration } from "@fm/api";
import { AuthProvider, secureTokenStore, tokensFromResponse, useAuth, type Tokens } from "@fm/auth";
import { useWidgetSync, type WidgetSessionStatus } from "@fm/widgets";
import { appTheme, BootSplash, ErrorBoundary, ThemeProvider } from "@fm/ui";
import { useAppFonts } from "@fm/ui/fonts";
import { createClient } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import { AuthService } from "@fm/sdk/auth/v1/auth_pb";
import Constants from "expo-constants";
import { Slot, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect } from "react";

import { useBootT } from "../components/i18n/index.tsx";
import { financeWidgetController } from "../components/widgets/runtime.ts";

const extra = Constants.expoConfig?.extra as
  | { apiBaseUrl?: string; serviceUrls?: Record<string, string> }
  | undefined;

const API_BASE_URL = extra?.apiBaseUrl ?? "http://localhost:8083";
const SERVICE_URLS = extra?.serviceUrls;

const refreshClient = createClient(
  AuthService,
  createConnectTransport({
    baseUrl: SERVICE_URLS?.auth ?? API_BASE_URL,
    useBinaryFormat: false,
  }),
);

async function refresh(refreshToken: string): Promise<Tokens> {
  const res = await refreshClient.refresh({ refreshToken });
  return tokensFromResponse(res, Date.now());
}

async function revoke(refreshToken: string): Promise<void> {
  await refreshClient.logout({ refreshToken });
}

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
      onError={(error) => console.error("[finance] unhandled render error", error)}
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
    if (status === "loading") return;
    const inAuthGroup = segments[0] === "(auth)";

    if (status === "anonymous" && !inAuthGroup) {
      router.replace("/(auth)/login");
    } else if (status === "authenticated" && inAuthGroup) {
      router.replace("/(app)");
    }
  }, [status, segments, router]);

  if (status === "loading") {
    return <BootSplash title={bootT("gate.appName")} label={bootT("gate.restoringSession")} />;
  }

  return (
    <ApiProvider baseUrl={API_BASE_URL} serviceUrls={SERVICE_URLS} getAccessToken={getToken} sessionGeneration={sessionGeneration} familyId={familyId} memberId={memberId}>
      <PushRegistration />
      <WidgetSync status={status} identity={`${familyId}:${memberId}`} />
      <Slot />
    </ApiProvider>
  );
}

function PushRegistration() {
  usePushRegistration({ app: "finance" });
  return null;
}

function WidgetSync({ status, identity }: { status: WidgetSessionStatus; identity: string }) {
  useWidgetSync(financeWidgetController, status, identity);
  return null;
}
