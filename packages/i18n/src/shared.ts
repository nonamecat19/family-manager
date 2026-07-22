import { en as words } from "./catalog/en.ts";
import { en as errorsEn } from "./catalog/errors/en.ts";
import { uk as errorsUk } from "./catalog/errors/uk.ts";
import { en as uiEn } from "./catalog/ui/en.ts";
import { uk as uiUk } from "./catalog/ui/uk.ts";
import { uk as wordsUk } from "./catalog/uk.ts";
import type { Leaf, Translations } from "./schema.ts";

const en = { ...words, ...uiEn, ...errorsEn };
const uk = { ...wordsUk, ...uiUk, ...errorsUk };

export type SharedCatalog = typeof en;

export type SharedKey = keyof SharedCatalog;

export type WithShared<D extends Translations> = D & Omit<SharedCatalog, keyof D>;

export function withShared<D extends Translations>(own: { en: D; uk: Record<keyof D, Leaf> }): {
  en: WithShared<D>;
  uk: Record<keyof WithShared<D>, Leaf>;
} {
  return {
    en: { ...en, ...own.en } as WithShared<D>,
    uk: { ...uk, ...own.uk } as Record<keyof WithShared<D>, Leaf>,
  };
}
