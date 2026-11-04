import { ThumbCache } from "./thumbCache.ts";

const LINK_KEPT_MS = 4 * 60_000;

const kept = new Map<string, { url: string; at: number }>();

const keyOf = (path: readonly string[]) => path.join("/");

export const thumbs = new ThumbCache({
  find: (path) => {
    const found = kept.get(keyOf(path));
    return found && Date.now() - found.at < LINK_KEPT_MS ? found.url : null;
  },
  save: async (path, url) => {
    kept.set(keyOf(path), { url, at: Date.now() });
    return url;
  },
  remove: (path) => {
    const prefix = keyOf(path);
    for (const key of [...kept.keys()]) if (key === prefix || key.startsWith(`${prefix}/`)) kept.delete(key);
  },
  owners: () => [...new Set([...kept.keys()].map((key) => key.split("/")[0] ?? ""))],
});
