import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { en } from "./catalog/errors/en.ts";
import { uk } from "./catalog/errors/uk.ts";
import { lookup } from "./lookup.ts";

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

function goSources(dir: string): string[] {
  return readdirSync(new URL(dir, root), { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return dir === "services/" && entry.name === "notes" ? [] : goSources(`${dir}${entry.name}/`);
    return entry.name.endsWith(".go") && !entry.name.endsWith("_test.go") ? [read(dir + entry.name)] : [];
  });
}

const shared = [...read("libs/go/rpc/reasons.go").matchAll(/^\s*Reason\w+\s*=\s*"(\w+)"/gm)]
  .map((match) => match[1] as string)
  .filter((reason) => reason !== "internal");

const notes = [
  ...read(
    "services/notes/src/main/java/com/example/notesjava/common/error/ErrorReasons.java",
  ).matchAll(/String \w+ = "(\w+)";/g),
].map((match) => match[1] as string);

const missing = goSources("services/")
  .flatMap((text) => [...text.matchAll(/\b[nN]otFound\("([A-Za-z ]+)"\)/g)])
  .map((match) => `${(match[1] as string).toLowerCase().replaceAll(" ", "_")}_not_found`);

const reasons = [...new Set([...shared, ...notes, ...missing])];

const catalogs = { en, uk } as const;

test("the contract was read", () => {
  assert.ok(shared.length > 80, String(shared.length));
  assert.ok(notes.length >= 20, String(notes.length));
  assert.ok(missing.includes("recipe_not_found"));
});

test("every reason in the contract reads as a sentence in both languages", () => {
  for (const [locale, catalog] of Object.entries(catalogs)) {
    for (const reason of reasons) {
      const key = `errors.reason.${reason}`;
      for (const count of [1, 2, 5, 21]) {
        const text = lookup(catalog, locale, key, { count, max: count });
        assert.ok(text && /[.]$/.test(text), `${locale} ${reason}: ${text}`);
      }
    }
  }
});

test("the catalog has no reason the services do not send", () => {
  const known = new Set(reasons.map((reason) => `errors.reason.${reason}`));
  const extra = Object.keys(en).filter((key) => key.startsWith("errors.reason.") && !known.has(key));
  assert.deepEqual(extra, []);
});

test("a message that cannot be filled in is not shown", () => {
  assert.equal(lookup(en, "en", "errors.reason.months_out_of_range"), undefined);
  assert.equal(lookup(en, "en", "errors.reason.too_many_steps"), undefined);
  assert.equal(lookup(en, "en", "errors.reason.brand_new"), undefined);
  assert.equal(lookup(en, "en", "toString"), undefined);
});
