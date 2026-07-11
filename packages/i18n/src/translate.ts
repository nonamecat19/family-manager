import { interpolate, selectPlural } from "./plural.ts";
import type { Leaf } from "./schema.ts";

export function translate(
  dictionary: Readonly<Record<string, Leaf>>,
  locale: string,
  key: string,
  params?: Record<string, string | number>,
): string {
  const leaf = dictionary[key];
  if (typeof leaf === "string") return interpolate(leaf, params);
  if (leaf === undefined) return key;
  const count = params?.count;
  if (typeof count !== "number") {
    throw new Error(`i18n: "${key}" is a pluralized key and needs a numeric "count" param`);
  }
  return selectPlural(locale, count, leaf, params);
}
