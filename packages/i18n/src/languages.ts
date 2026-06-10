export const LOCALES = ["uk", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "uk";

export const FORMAT_TAGS: Record<Locale, string> = { uk: "uk-UA", en: "en-GB" };

export const DEFAULT_TIME_ZONE = "Europe/Kyiv";

export function matchLocale(tag: string | null | undefined): Locale | null {
  const subtag = tag?.toLowerCase().split(/[-_]/)[0];
  return LOCALES.find((locale) => locale === subtag) ?? null;
}
