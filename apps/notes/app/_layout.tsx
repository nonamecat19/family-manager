import "../global.css";

import { isRefreshRejection } from "@fm/api";
import { appExtra, authUrlOf } from "@fm/api/app-extra";
import { createSessionRefresher } from "@fm/api/session";
import { AuthProvider, secureTokenStore } from "@fm/auth";
import { appTheme, ErrorBoundary, Loading, ThemeProvider } from "@fm/ui/notes-app";
import { useAppFonts } from "@fm/ui/fonts";
import Constants from "expo-constants";

import { useBootT } from "../components/i18n/index.ts";
import { NotesSessionProvider } from "../providers/NotesSession.tsx";

const extra = appExtra(Constants.expoConfig?.extra, "http://localhost:8085");
const refresher = createSessionRefresher({ authUrl: authUrlOf(extra) });

export default function RootLayout() {
  const fontsLoaded = useAppFonts();
  const bootT = useBootT();

  if (!fontsLoaded) {
    return (
      <ThemeProvider theme={appTheme}>
        <Loading label={bootT("app.booting")} />
      </ThemeProvider>
    );
  }

  return (
    <ErrorBoundary
      message={bootT("app.crashed")}
      retryLabel={bootT("common.tryAgain")}
      onError={(error) => console.error("[notes] unhandled render error", error)}
    >
      <ThemeProvider theme={appTheme}>
        <AuthProvider store={secureTokenStore} refresh={refresher.refresh} revoke={refresher.revoke} isRefreshRejection={isRefreshRejection}>
          <NotesSessionProvider apiBaseUrl={extra.apiBaseUrl} serviceUrls={extra.serviceUrls} />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
