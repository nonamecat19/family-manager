import "../global.css";

import { isRefreshRejection } from "@fm/api";
import { AuthProvider, secureTokenStore, tokensFromResponse, type Tokens } from "@fm/auth";
import { appTheme, ErrorBoundary, Loading, ThemeProvider } from "@fm/ui";
import { useAppFonts } from "@fm/ui/fonts";

import { useBootT } from "../components/i18n/index.tsx";
import { createClient } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import { AuthService } from "@fm/sdk/auth/v1/auth_pb";
import Constants from "expo-constants";
import { Slot } from "expo-router";
import { setStatusBarStyle } from "expo-status-bar";
import { useEffect } from "react";

import { SessionProvider } from "../providers/session.tsx";

const extra = Constants.expoConfig?.extra as
  | { apiBaseUrl?: string; serviceUrls?: Record<string, string> }
  | undefined;

const API_BASE_URL = extra?.apiBaseUrl ?? "http://localhost:8084";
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

export default function RootLayout() {
  const fontsLoaded = useAppFonts();
  const bootT = useBootT();

  useEffect(() => {
    setStatusBarStyle("dark");
  }, []);

  if (!fontsLoaded) {
    return (
      <ThemeProvider theme={appTheme}>
        <Loading label={bootT("kitchen.warmingOven")} />
      </ThemeProvider>
    );
  }

  return (
    <ErrorBoundary
      message={bootT("kitchen.somethingBurned")}
      retryLabel={bootT("common.tryAgain")}
      onError={(error) => console.error("[recipes] unhandled render error", error)}
    >
      <ThemeProvider theme={appTheme}>
        <AuthProvider
          store={secureTokenStore}
          refresh={refresh}
          revoke={revoke}
          isRefreshRejection={isRefreshRejection}
        >
          <SessionProvider apiBaseUrl={API_BASE_URL} serviceUrls={SERVICE_URLS}>
            <Slot />
          </SessionProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
