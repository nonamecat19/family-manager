export interface SeedLocaleInput {
  accountLocale: string | undefined;
  accountChosen: boolean;
  accountSettled: boolean;
  localLocale: string | undefined;
}

export function seedLocale(input: SeedLocaleInput): string | null {
  if (!input.accountSettled || input.localLocale === undefined) return null;
  if (input.accountChosen && input.accountLocale) return input.accountLocale;
  return input.localLocale;
}
