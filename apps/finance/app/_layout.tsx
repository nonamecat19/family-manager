import "../global.css";

import { isRefreshRejection } from "@fm/api";
import { appExtra, authUrlOf } from "@fm/api/app-extra";
import { createSessionRefresher } from "@fm/api/session";
import { AuthProvider, secureTokenStore } from "@fm/auth";
import { appTheme, BootSplash, ErrorBoundary, ThemeProvider } from "@fm/ui";
import { useAppFonts } from "@fm/ui/fonts";
import Constants from "expo-constants";
import { setStatusBarStyle } from "expo-status-bar";
import { useEffect } from "react";

import { useBootT } from "../i18n/index.tsx";
import { SessionGate } from "../providers/session.tsx";

const extra = appExtra(Constants.expoConfig?.extra, "http://localhost:8083");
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
      <ThemeProvider theme={appTheme}>
        <AuthProvider
          store={secureTokenStore}
          refresh={refresh}
          revoke={revoke}
          isRefreshRejection={isRefreshRejection}
        >
          <SessionGate baseUrl={extra.apiBaseUrl} serviceUrls={extra.serviceUrls} />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
