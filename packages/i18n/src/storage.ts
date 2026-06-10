import { matchLocale, type Locale } from "./languages.ts";

export const LOCALE_KEY = "fm.locale";

export const legacyLocaleKey = (app: string) => `fm.${app}.locale`;

export interface LocaleStore {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
}

export async function readStoredLocale(store: LocaleStore, app: string): Promise<Locale | null> {
  const current = matchLocale(await store.getItemAsync(LOCALE_KEY));
  if (current) return current;

  const legacyKey = legacyLocaleKey(app);
  const legacy = matchLocale(await store.getItemAsync(legacyKey));
  if (!legacy) return null;

  const newer = matchLocale(await store.getItemAsync(LOCALE_KEY));
  if (newer) return newer;

  try {
    await store.setItemAsync(LOCALE_KEY, legacy);
    await store.deleteItemAsync(legacyKey);
  } catch {
    return legacy;
  }
  return legacy;
}
