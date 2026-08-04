import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useColorScheme } from "react-native";

import type { Theme, ThemeName, ThemePreference } from "@fm/theme";
import { inScheme, resolveScheme, themes } from "@fm/theme";

const ThemeContext = createContext<Theme | null>(null);

export interface ThemeProviderProps {
  theme: Theme | ThemeName;
  preference?: ThemePreference;
  children: ReactNode;
}

export function ThemeProvider({ theme, preference = "light", children }: ThemeProviderProps) {
  const system = useColorScheme();
  const scheme = resolveScheme(preference, system);
  const resolved = useMemo(
    () => inScheme(typeof theme === "string" ? themes[theme] : theme, scheme),
    [theme, scheme],
  );
  return <ThemeContext.Provider value={resolved}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const theme = useContext(ThemeContext);
  if (!theme) {
    throw new Error(
      "useTheme: no <ThemeProvider> above this component. Wrap the app's root layout in one, " +
        'e.g. <ThemeProvider theme={appTheme}>.',
    );
  }
  return theme;
}
