import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { AppState, View } from "react-native";

import { acceptsPendingChoice, accountLocale, type AccountSettings } from "./account.ts";
import { createFormatters, type Formatters } from "./format.ts";
import { DEFAULT_LOCALE, type Locale } from "./languages.ts";
import { deviceLocale, deviceTimeZone } from "./locale.ts";
import { lookup } from "./lookup.ts";
import { pendingChoice, savedLocale, saveLocale } from "./savedLocale.ts";
import type { Leaf, StaticKey, Translations } from "./schema.ts";
import { withShared, type WithShared } from "./shared.ts";
import { translate } from "./translate.ts";

export type TranslateParams = Record<string, string | number>;

const subscribeNever = () => () => {};
const defaultLocale = (): Locale => DEFAULT_LOCALE;

export interface AppI18nConfig<D extends Translations> {
  app: string;
  dictionaries: { en: D; uk: Record<keyof D, Leaf> };
  bootBackground: string;
  account: {
    useAuth: () => { status: string; claims?: { userId?: string } | null };
    useUserSettings: (options: { enabled: boolean }) => {
      data?: { settings?: AccountSettings };
      refetch: () => unknown;
    };
    useUpdateUserSettings: () => {
      mutate: (changes: { locale: string }) => void;
      mutateAsync: (changes: { locale: string }) => Promise<unknown>;
    };
  };
  labels: {
    Provider: (props: {
      translate: (key: string, params?: TranslateParams) => string;
      children: ReactNode;
    }) => ReactNode;
    fallback: (key: string, params?: TranslateParams) => string;
  };
  errors: (
    translate: (key: string, params?: TranslateParams) => string | undefined,
  ) => void;
}

export interface AppI18n<D extends Translations> {
  I18nProvider: (props: { children: ReactNode }) => ReactNode;
  useI18n: () => I18nContextValue<D>;
  useBootT: () => (key: StaticKey<D>) => string;
  deviceLocale: () => Locale;
  headlessI18n: () => Promise<HeadlessI18n<D>>;
}

export type HeadlessI18n<D extends Translations> = Pick<I18nContextValue<D>, "locale" | "t" | "format">;

export interface I18nContextValue<D extends Translations> {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: keyof D, params?: TranslateParams) => string;
  format: Formatters;
}

export function createAppI18n<D extends Translations>(config: AppI18nConfig<D>): AppI18n<WithShared<D>> {
  const { app, bootBackground, account, labels } = config;
  const dictionaries = withShared(config.dictionaries);
  type M = WithShared<D>;

  const I18nContext = createContext<I18nContextValue<M> | null>(null);

  function I18nProvider({ children }: { children: ReactNode }) {
    const auth = account.useAuth();
    const authenticated = auth.status === "authenticated";
    const userId = auth.claims?.userId ?? "";
    const settings = account.useUserSettings({ enabled: authenticated });
    const update = account.useUpdateUserSettings();
    const accountSettings = settings.data?.settings;
    const remoteLocale = accountLocale(accountSettings);
    const newAccount = authenticated && acceptsPendingChoice(accountSettings);
    const hasSetting = authenticated && remoteLocale !== null;

    const [locale, setLocaleState] = useState<Locale>(deviceLocale);
    const [ready, setReady] = useState(false);
    const remote = useRef(remoteLocale);
    remote.current = remoteLocale;

    useEffect(() => {
      if (!remoteLocale) return;
      setLocaleState(remoteLocale);
      saveLocale(remoteLocale);
    }, [remoteLocale]);

    const save = useRef(update.mutateAsync);
    save.current = update.mutateAsync;

    useEffect(() => {
      const root = (globalThis as { document?: { documentElement: { lang: string } } }).document?.documentElement;
      if (root) root.lang = locale;
    }, [locale]);

    const refresh = useRef(settings.refetch);
    refresh.current = settings.refetch;

    useEffect(() => {
      if (!authenticated) return;
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") void refresh.current();
      });
      return () => subscription.remove();
    }, [authenticated]);

    useEffect(() => {
      if (hasSetting) void pendingChoice.clear();
    }, [hasSetting]);

    useEffect(() => {
      if (!newAccount || !userId) return;
      let cancelled = false;
      pendingChoice
        .claim(userId)
        .then(async (pending) => {
          if (cancelled || !pending) return;
          setLocaleState(pending);
          saveLocale(pending);
          await save.current({ locale: pending });
          await pendingChoice.clear();
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, [newAccount, userId]);

    useEffect(() => {
      let cancelled = false;
      savedLocale(app)
        .then((stored) => {
          if (cancelled || remote.current || !stored) return;
          setLocaleState(stored);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setReady(true);
        });
      return () => {
        cancelled = true;
      };
    }, []);

    const setLocale = useCallback(
      (next: Locale) => {
        setLocaleState(next);
        saveLocale(next);
        if (authenticated) {
          void pendingChoice.clear();
          update.mutate({ locale: next });
        } else {
          void pendingChoice.write(next);
        }
      },
      [authenticated, update],
    );

    const t = useCallback(
      (key: keyof M, params?: TranslateParams): string =>
        translate(dictionaries[locale], locale, String(key), params),
      [locale],
    );

    const translateLabel = useCallback(
      (key: string, params?: TranslateParams): string =>
        Object.hasOwn(dictionaries.en, key) ? t(key as keyof M, params) : labels.fallback(key, params),
      [t],
    );

    config.errors(
      useCallback(
        (key: string, params?: TranslateParams) => lookup(dictionaries[locale], locale, key, params),
        [locale],
      ),
    );

    const timeZone = deviceTimeZone();
    const format = useMemo(() => createFormatters(locale, timeZone), [locale, timeZone]);

    const value = useMemo<I18nContextValue<M>>(
      () => ({ locale, setLocale, t, format }),
      [locale, setLocale, t, format],
    );

    if (!ready) return <View style={{ flex: 1, backgroundColor: bootBackground }} />;

    return (
      <I18nContext.Provider value={value}>
        <labels.Provider translate={translateLabel}>{children}</labels.Provider>
      </I18nContext.Provider>
    );
  }

  function useI18n(): I18nContextValue<M> {
    const ctx = useContext(I18nContext);
    if (!ctx) throw new Error("useI18n must be used inside an I18nProvider");
    return ctx;
  }

  function useBootT(): (key: StaticKey<M>) => string {
    const locale = useSyncExternalStore(subscribeNever, deviceLocale, defaultLocale);
    return useCallback(
      (key: StaticKey<M>): string => {
        const leaf = dictionaries[locale][key];
        return typeof leaf === "string" ? leaf : String(key);
      },
      [locale],
    );
  }

  async function headlessI18n(): Promise<HeadlessI18n<M>> {
    const locale = (await savedLocale(app).catch(() => null)) ?? deviceLocale();
    return {
      locale,
      t: (key, params) => translate(dictionaries[locale], locale, String(key), params),
      format: createFormatters(locale, deviceTimeZone()),
    };
  }

  return { I18nProvider, useI18n, useBootT, deviceLocale, headlessI18n };
}
