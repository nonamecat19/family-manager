import "../global.css";

import { isRefreshRejection } from "@fm/api";
import { appExtra, authUrlOf } from "@fm/api/app-extra";
import { createSessionRefresher } from "@fm/api/session";
import { AuthProvider, secureTokenStore } from "@fm/auth";
import { appTheme, ErrorBoundary, Loading, ThemeProvider } from "@fm/ui";
import { useAppFonts } from "@fm/ui/fonts";
import Constants from "expo-constants";
import { Slot } from "expo-router";
import { setStatusBarStyle } from "expo-status-bar";
import { useEffect } from "react";

import { useBootT } from "../components/i18n/index.tsx";
import { SessionProvider } from "../providers/session.tsx";

const extra = appExtra(Constants.expoConfig?.extra, "http://localhost:8084");
const { refresh, revoke } = createSessionRefresher({ authUrl: authUrlOf(extra) });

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
          <SessionProvider apiBaseUrl={extra.apiBaseUrl} serviceUrls={extra.serviceUrls}>
            <Slot />
          </SessionProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
