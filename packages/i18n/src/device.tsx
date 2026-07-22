import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { View } from "react-native";

import { en as libraryEn } from "./catalog/ui/en.ts";
import { uk as libraryUk } from "./catalog/ui/uk.ts";
import { DEFAULT_LOCALE, type Locale } from "./languages.ts";
import { deviceLocale } from "./locale.ts";
import { savedLocale, saveLocale } from "./savedLocale.ts";
import type { Leaf, StaticKey, Translations } from "./schema.ts";
import { translate } from "./translate.ts";

export type { Locale } from "./languages.ts";
export type { Leaf, Translations } from "./schema.ts";

export type DeviceTranslate<D extends Translations> = (
  key: keyof D,
  params?: Record<string, string | number>,
) => string;

export interface DeviceI18nContextValue<D extends Translations> {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: DeviceTranslate<D>;
}

type LabelTranslate = (key: string, params?: Record<string, string | number>) => string;

export interface DeviceLabels {
  Provider: (props: { translate: LabelTranslate; children: ReactNode }) => ReactNode;
  fallback: LabelTranslate;
}

const subscribeNever = () => () => {};
const defaultLocale = (): Locale => DEFAULT_LOCALE;
const libraryLabels: Record<Locale, Readonly<Record<string, Leaf>>> = { en: libraryEn, uk: libraryUk };

export function createDeviceI18n<D extends Translations>(config: {
  app: string;
  dictionaries: { en: D; uk: Record<keyof D, Leaf> };
  bootBackground: string;
  labels: DeviceLabels;
}) {
  const { app, dictionaries, bootBackground, labels } = config;
  const Context = createContext<DeviceI18nContextValue<D> | null>(null);

  function I18nProvider({ children }: { children: ReactNode }) {
    const [locale, setLocaleState] = useState<Locale>(deviceLocale);
    const [ready, setReady] = useState(false);

    useEffect(() => {
      let cancelled = false;
      savedLocale(app)
        .then((stored) => {
          if (!cancelled && stored) setLocaleState(stored);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setReady(true);
        });
      return () => {
        cancelled = true;
      };
    }, []);

    useEffect(() => {
      const root = (globalThis as { document?: { documentElement: { lang: string } } }).document?.documentElement;
      if (root) root.lang = locale;
    }, [locale]);

    const setLocale = useCallback((next: Locale) => {
      setLocaleState(next);
      saveLocale(next);
    }, []);

    const value = useMemo<DeviceI18nContextValue<D>>(
      () => ({
        locale,
        setLocale,
        t: (key, params) => translate(dictionaries[locale], locale, String(key), params),
      }),
      [locale, setLocale],
    );

    const translateLabel = useCallback<LabelTranslate>(
      (key, params) =>
        Object.hasOwn(libraryEn, key) ? translate(libraryLabels[locale], locale, key, params) : labels.fallback(key, params),
      [locale],
    );

    if (!ready) return <View style={{ flex: 1, backgroundColor: bootBackground }} />;

    return (
      <Context.Provider value={value}>
        <labels.Provider translate={translateLabel}>{children}</labels.Provider>
      </Context.Provider>
    );
  }

  function useI18n(): DeviceI18nContextValue<D> {
    const ctx = useContext(Context);
    if (!ctx) throw new Error("useI18n must be used inside an I18nProvider");
    return ctx;
  }

  function useBootT(): (key: StaticKey<D>) => string {
    const locale = useSyncExternalStore(subscribeNever, deviceLocale, defaultLocale);
    return useCallback((key: StaticKey<D>) => translate(dictionaries[locale], locale, String(key)), [locale]);
  }

  return { I18nProvider, useI18n, useBootT };
}
