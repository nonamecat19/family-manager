import * as SecureStore from "expo-secure-store";

import type { Locale } from "./languages.ts";
import { LOCALE_KEY, readStoredLocale } from "./storage.ts";

export const savedLocale = (app: string): Promise<Locale | null> => readStoredLocale(SecureStore, app);

export function saveLocale(locale: Locale): void {
  SecureStore.setItemAsync(LOCALE_KEY, locale).catch(() => {});
}
