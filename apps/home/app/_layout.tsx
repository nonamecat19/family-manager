import "../global.css";

import { I18nProvider, useBootT } from "../components/i18n/index.ts";
import { Alegreya_800ExtraBold } from "@expo-google-fonts/alegreya/800ExtraBold";
import { NunitoSans_400Regular } from "@expo-google-fonts/nunito-sans/400Regular";
import { NunitoSans_500Medium } from "@expo-google-fonts/nunito-sans/500Medium";
import { NunitoSans_600SemiBold } from "@expo-google-fonts/nunito-sans/600SemiBold";
import { NunitoSans_700Bold } from "@expo-google-fonts/nunito-sans/700Bold";
import { NunitoSans_800ExtraBold } from "@expo-google-fonts/nunito-sans/800ExtraBold";
import { appTheme, BootSplash, ThemeProvider } from "@fm/ui/core";
import { useFonts } from "expo-font";
import { Slot } from "expo-router";
import { StatusBar } from "expo-status-bar";

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Alegreya_800ExtraBold,
    NunitoSans_400Regular,
    NunitoSans_500Medium,
    NunitoSans_600SemiBold,
    NunitoSans_700Bold,
    NunitoSans_800ExtraBold,
  });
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
