import "react-native-css-interop/dist/runtime/components";
import "./preview.css";

import type { Preview } from "@storybook/react-native-web-vite";
import { useEffect, type ReactNode } from "react";
import { View } from "react-native";

import { interpolate, selectPlural, withShared } from "@fm/i18n";

import { loadAppFonts } from "../src/fonts.ts";
import { pseudo } from "../src/longText/pseudo.ts";
import { expectPseudoFits, PSEUDO_SKIPPED_TITLE, pseudoArgs } from "../src/longText/pseudoStories.ts";
import { appTheme, defaultUiTranslate, ThemeProvider, UiLabelsProvider, useTheme } from "../src/index.ts";

const dictionaries = withShared({ en: {}, uk: {} });
type Locale = keyof typeof dictionaries | "pseudo";

function translator(locale: Locale): (key: string, vars?: Record<string, string | number>) => string {
  if (locale === "pseudo") {
    const english = translator("en");
    return (key: string, vars?: Record<string, string | number>) => pseudo(english(key, vars));
  }
  const dictionary: Record<string, unknown> = dictionaries[locale];
  return (key: string, vars?: Record<string, string | number>) => {
    if (!Object.hasOwn(dictionary, key)) return defaultUiTranslate(key, vars);
    const leaf = dictionary[key];
    if (typeof leaf === "string") return interpolate(leaf, vars);
    const count = vars?.count;
    if (typeof count === "number") return selectPlural(locale, count, leaf as Parameters<typeof selectPlural>[2], vars);
    return key;
  };
}

function Ground({ children }: { children: ReactNode }) {
  const t = useTheme();
  useEffect(() => {
    document.body.style.backgroundColor = t.bg;
  }, [t.bg]);
  return <View style={{ backgroundColor: t.bg, padding: 16, flexGrow: 1 }}>{children}</View>;
}

function Frame({
  scheme,
  locale,
  textSize,
  children,
}: {
  scheme: "light" | "dark";
  locale: Locale;
  textSize: number;
  children: ReactNode;
}) {
  useEffect(() => {
    document.documentElement.lang = locale === "pseudo" ? "en" : locale;
  }, [locale]);
  useEffect(() => {
    document.body.style.setProperty("zoom", String(textSize));
    return () => {
      document.body.style.removeProperty("zoom");
    };
  }, [textSize]);
  return (
    <ThemeProvider theme={appTheme} preference={scheme}>
      <UiLabelsProvider translate={translator(locale)}>
        <Ground>{children}</Ground>
      </UiLabelsProvider>
    </ThemeProvider>
  );
}

function stretched({ globals, title }: { globals: Record<string, unknown>; title: string }): boolean {
  return globals.locale === "pseudo" && !title.startsWith(PSEUDO_SKIPPED_TITLE);
}

const preview: Preview = {
  tags: ["autodocs"],
  loaders: [loadAppFonts],
  parameters: {
    layout: "fullscreen",
    a11y: { test: "error" },
    viewport: {
      options: {
        narrow: { name: "Phone 320", styles: { width: "320px", height: "640px" }, type: "mobile" },
        phone: { name: "Phone 390", styles: { width: "390px", height: "844px" }, type: "mobile" },
        tablet: { name: "Tablet 768", styles: { width: "768px", height: "1024px" }, type: "tablet" },
        desktop: { name: "Desktop 1240", styles: { width: "1240px", height: "800px" }, type: "desktop" },
      },
    },
  },
  initialGlobals: {
    scheme: "light",
    locale: "en",
    textSize: "1",
    viewport: { value: "phone", isRotated: false },
  },
  globalTypes: {
    scheme: {
      description: "Colour scheme",
      toolbar: { title: "Theme", icon: "circlehollow", dynamicTitle: true, items: ["light", "dark"] },
    },
    locale: {
      description: "Language",
      toolbar: {
        title: "Language",
        icon: "globe",
        dynamicTitle: true,
        items: [
          { value: "en", title: "English" },
          { value: "uk", title: "Українська" },
          { value: "pseudo", title: "Pseudo +40%" },
        ],
      },
    },
    textSize: {
      description: "Text size, applied as page zoom",
      toolbar: {
        title: "Text size",
        icon: "zoom",
        dynamicTitle: true,
        items: [
          { value: "1", title: "100%" },
          { value: "1.3", title: "130%" },
          { value: "2", title: "200%" },
        ],
      },
    },
  },
  decorators: [
    (Story, context) => (
      <Frame
        scheme={context.globals.scheme === "dark" ? "dark" : "light"}
        locale={context.globals.locale === "uk" || context.globals.locale === "pseudo" ? context.globals.locale : "en"}
        textSize={Number(context.globals.textSize) || 1}
      >
        {stretched(context) ? <Story args={pseudoArgs(context.args)} /> : <Story />}
      </Frame>
    ),
  ],
  afterEach: async (context) => {
    if (stretched(context)) await expectPseudoFits(context.canvasElement, context.parameters.pseudo);
  },
};

export default preview;
