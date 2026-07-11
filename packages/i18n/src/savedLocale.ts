import * as SecureStore from "expo-secure-store";

import type { Locale } from "./languages.ts";
import { createLocaleSaver, createPendingChoice, readStoredLocale } from "./storage.ts";

export const pendingChoice = createPendingChoice(SecureStore);

export const savedLocale = (app: string): Promise<Locale | null> => readStoredLocale(SecureStore, app);

const saver = createLocaleSaver(SecureStore);

export const saveLocale = (locale: Locale): void => void saver.save(locale);

export const subscribeSavedLocale = saver.subscribe;
