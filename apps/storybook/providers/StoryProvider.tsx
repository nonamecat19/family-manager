import type { Decorator } from "@storybook/react-native";
import type { ReactNode } from "react";

import { appTheme, BootSplash, Screen, ThemeProvider } from "@fm/ui/core";
import { useAppFonts } from "@fm/ui/fonts";

import { I18nProvider, useBootT } from "../components/i18n/index.ts";

export function StoryProvider({ children }: { children: ReactNode }) {
  const fontsLoaded = useAppFonts();
  const bootT = useBootT();
  return (
    <ThemeProvider theme={appTheme}>
      {fontsLoaded ? (
        <I18nProvider>
          <Screen edges={[]}>{children}</Screen>
        </I18nProvider>
      ) : (
        <BootSplash title={bootT("app.title")} label={bootT("app.starting")} />
      )}
    </ThemeProvider>
  );
}

export const withStoryProvider: Decorator = (Story) => <StoryProvider>{Story()}</StoryProvider>;
