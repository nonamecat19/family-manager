import { createDeviceI18n, type DeviceTranslate } from "@fm/i18n/device";
import { defaultUiTranslate, organic, UiLabelsProvider } from "@fm/ui/core";

import { en } from "./translations/en.ts";
import { uk } from "./translations/uk.ts";

export const { I18nProvider, useI18n, useBootT } = createDeviceI18n<typeof en>({
  app: "storybook",
  dictionaries: { en, uk },
  bootBackground: organic.bg,
  labels: { Provider: UiLabelsProvider, fallback: defaultUiTranslate },
});

export type TranslationKey = keyof typeof en;
export type Translate = DeviceTranslate<typeof en>;
