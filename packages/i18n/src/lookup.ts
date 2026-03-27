import { interpolate, selectPlural } from "./plural.ts";
import type { Leaf } from "./schema.ts";

export function lookup(
  dictionary: Readonly<Record<string, Leaf>>,
  locale: string,
  key: string,
  params?: Record<string, string | number>,
): string | undefined {
  if (!Object.hasOwn(dictionary, key)) return undefined;
  const leaf = dictionary[key] as Leaf;
  const count = params?.count;
  let text: string;
  if (typeof leaf === "string") text = interpolate(leaf, params);
  else if (typeof count === "number") text = selectPlural(locale, count, leaf, params);
  else return undefined;
  return /\{\w+\}/.test(text) ? undefined : text;
}
