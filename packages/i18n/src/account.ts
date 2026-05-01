import { matchLocale, type Locale } from "./languages.ts";

export interface AccountSettings {
  locale?: string;
  updatedAt?: unknown;
}

export function accountLocale(settings: AccountSettings | undefined): Locale | null {
  return settings?.updatedAt ? matchLocale(settings.locale) : null;
}

export function acceptsPendingChoice(settings: AccountSettings | undefined): boolean {
  return settings !== undefined && !settings.updatedAt;
}
