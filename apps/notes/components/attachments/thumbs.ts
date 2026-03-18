import { Directory, File, Paths } from "expo-file-system";

import { ThumbCache } from "./thumbCache.ts";

const root = () => new Directory(Paths.cache, "note-files");

function at(path: readonly string[]): Directory {
  return new Directory(root(), ...path.slice(0, -1));
}

export const thumbs = new ThumbCache({
  find: (path) => {
    const file = new File(at(path), path[path.length - 1] ?? "");
    return file.exists ? file.uri : null;
  },
  save: async (path, url) => {
    const folder = at(path);
    folder.create({ intermediates: true, idempotent: true });
    const file = new File(folder, path[path.length - 1] ?? "");
    if (file.exists) file.delete();
    return (await File.downloadFileAsync(url, file)).uri;
  },
  remove: (path) => {
    if (path.length >= 3) {
      const file = new File(at(path), path[path.length - 1] ?? "");
      if (file.exists) file.delete();
      return;
    }
    const folder = new Directory(root(), ...path);
    if (folder.exists) folder.delete();
  },
  owners: () => (root().exists ? root().list().map((entry) => entry.name) : []),
});
