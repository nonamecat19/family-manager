import { matchLocale, type Locale } from "./languages.ts";

export const LOCALE_KEY = "fm.locale";

export const PENDING_LOCALE_KEY = "fm.locale.pending";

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

export function createPendingChoice(store: LocaleStore) {
  let memory: Locale | null = null;
  return {
    async read(): Promise<Locale | null> {
      try {
        return matchLocale(await store.getItemAsync(PENDING_LOCALE_KEY)) ?? memory;
      } catch {
        return memory;
      }
    },
    async write(locale: Locale): Promise<void> {
      memory = locale;
      try {
        await store.setItemAsync(PENDING_LOCALE_KEY, locale);
      } catch {
        return;
      }
    },
    async clear(): Promise<void> {
      memory = null;
      try {
        await store.deleteItemAsync(PENDING_LOCALE_KEY);
      } catch {
        return;
      }
    },
  };
}

export function createLocaleSaver(store: LocaleStore) {
  const listeners = new Set<(locale: Locale) => void>();
  let announced: Locale | null = null;
  return {
    async save(locale: Locale): Promise<void> {
      try {
        await store.setItemAsync(LOCALE_KEY, locale);
      } catch {
        return;
      }
      if (locale === announced) return;
      announced = locale;
      for (const listener of listeners) listener(locale);
    },
    subscribe(listener: (locale: Locale) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
