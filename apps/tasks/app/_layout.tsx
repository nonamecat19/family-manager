import "../global.css";

import { isRefreshRejection } from "@fm/api";
import { appExtra, authUrlOf } from "@fm/api/app-extra";
import { createSessionRefresher } from "@fm/api/session";
import { AuthProvider } from "@fm/auth";
import { appTheme, BootSplash, ErrorBoundary, ThemeProvider } from "@fm/ui";
import { useAppFonts } from "@fm/ui/fonts";
import Constants from "expo-constants";
import { setStatusBarStyle } from "expo-status-bar";
import { useEffect } from "react";

import { useBootT } from "../components/i18n/index.tsx";
import { tasksTokenStore } from "../components/session/tokenStore";
import { SessionGate } from "../providers/session.tsx";

const extra = appExtra(Constants.expoConfig?.extra, "http://localhost:8088");
const { refresh, revoke } = createSessionRefresher({ authUrl: authUrlOf(extra) });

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
      onError={(error) => console.error("[tasks] unhandled render error", error)}
    >
      <ThemeProvider theme={theme}>
        <AuthProvider
          store={tasksTokenStore}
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
