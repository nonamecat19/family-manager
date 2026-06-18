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
    } else if (/\.(tsx|ts|jsx|js)$/.test(entry.name) && !entry.name.startsWith("_") && !/\.test\./.test(entry.name)) {
      found.push(`${prefix}${entry.name.replace(/(\.(web|native|android|ios))?\.(tsx|ts|jsx|js)$/, "")}`);
    }
  }
  return [...new Set(found)];
}

test("every screen in the app group is declared in the phone tab navigator", () => {
  const layout = readFileSync(path.join(group, "_layout.tsx"), "utf8");
  const declared = new Set([...layout.matchAll(/<Tabs\.Screen\s+name="([^"]+)"/g)].map((match) => match[1] ?? ""));
  const files = routes(group);
  assert.deepEqual(files.filter((route) => !declared.has(route)), []);
  assert.deepEqual([...declared].filter((route) => !files.includes(route)), []);
});
