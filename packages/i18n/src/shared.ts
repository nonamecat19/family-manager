import { en } from "./catalog/en.ts";
import { uk } from "./catalog/uk.ts";
import type { Leaf, Translations } from "./schema.ts";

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
