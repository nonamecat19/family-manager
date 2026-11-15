import type { Translate } from "./format.ts";

export function pendingCountLabel(t: Translate, total: number | undefined, loaded: number, hasNextPage: boolean): string {
  if (total !== undefined) return t("capture.subtitle", { count: total });
  return t(hasNextPage ? "capture.subtitleAtLeast" : "capture.subtitle", { count: loaded });
}
