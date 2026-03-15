import "../global.css";

import { isRefreshRejection } from "@fm/api";
import { AuthProvider, secureTokenStore, tokensFromResponse, type Tokens } from "@fm/auth";
import { appTheme, BootSplash, ErrorBoundary, ThemeProvider } from "@fm/ui";
import { useAppFonts } from "@fm/ui/fonts";
import { createClient } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import { AuthService } from "@fm/sdk/auth/v1/auth_pb";
import Constants from "expo-constants";
import { setStatusBarStyle } from "expo-status-bar";
import { useEffect } from "react";

import { useBootT } from "../components/i18n/index.tsx";
import { SessionGate } from "../providers/session.tsx";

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

  useEffect(() => {
    setStatusBarStyle("dark");
  }, []);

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
          <SessionGate baseUrl={API_BASE_URL} serviceUrls={SERVICE_URLS} />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
