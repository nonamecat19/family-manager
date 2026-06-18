import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const group = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "app", "(app)");

function routes(folder: string, prefix = ""): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      found.push(...routes(path.join(folder, entry.name), `${prefix}${entry.name}/`));
    } else if (/\.tsx$/.test(entry.name) && !entry.name.startsWith("_")) {
      found.push(`${prefix}${entry.name.replace(/\.tsx$/, "")}`);
    }
  }
  return found;
}

test("every screen in the app group is declared in the phone tab navigator", () => {
  const layout = readFileSync(path.join(group, "_layout.tsx"), "utf8");
  const declared = new Set([...layout.matchAll(/<Tabs\.Screen\s+name="([^"]+)"/g)].map((match) => match[1]));
  const missing = routes(group).filter((route) => !declared.has(route));
  assert.deepEqual(missing, []);
});
