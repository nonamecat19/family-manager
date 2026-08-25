import "../global.css";

import { I18nProvider, useBootT } from "../components/i18n/index.ts";
import { appTheme, BootSplash, ThemeProvider } from "@fm/ui/core";
import { useAppFonts } from "@fm/ui/fonts";
import { Slot } from "expo-router";
import { StatusBar } from "expo-status-bar";

export default function RootLayout() {
  const fontsLoaded = useAppFonts();
  const bootT = useBootT();

  return (
    <ThemeProvider theme={appTheme}>
      {fontsLoaded ? (
        <I18nProvider>
          <Slot />
        </I18nProvider>
      ) : (
        <BootSplash title={bootT("app.title")} label={bootT("app.starting")} />
      )}
      <StatusBar style="dark" />
    </ThemeProvider>
  );
}
