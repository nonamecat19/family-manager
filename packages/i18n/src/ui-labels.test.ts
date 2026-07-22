import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { DEFAULT_LABELS } from "../../ui/src/labelDefaults.ts";
import { en as words } from "./catalog/en.ts";
import { en as errors } from "./catalog/errors/en.ts";
import { en } from "./catalog/ui/en.ts";
import { uk } from "./catalog/ui/uk.ts";
import type { Leaf } from "./schema.ts";
import { withShared } from "./shared.ts";

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const uiSource = path.join(repo, "packages/ui/src");
const KEY = /["'`]((?:common|settings|ui|nutrition|notifications)\.[\w.]+)["'`]/g;
const TOPIC_PREFIX = "notifications.topic.";

const labels = en as Record<string, Leaf>;
const ukLabels = uk as Record<string, Leaf>;

function libraryFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "longText" ? [] : libraryFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.(test|stories)\.tsx?$|labelDefaults\.ts$/.test(entry.name) ? [full] : [];
  });
}

const sources = libraryFiles(uiSource).map((file) => ({ file, text: readFileSync(file, "utf8") }));

const forms = (leaf: Leaf) => (typeof leaf === "string" ? { other: leaf } : leaf);
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

test("the library catalog has the same keys in English and Ukrainian", () => {
  assert.deepEqual(Object.keys(ukLabels).sort(), Object.keys(labels).sort());
});

test("every library label keeps its placeholders and plural forms in Ukrainian", () => {
  for (const [key, leaf] of Object.entries(labels)) {
    const english = forms(leaf);
    const ukrainian = forms(ukLabels[key]!);
    assert.equal(typeof ukLabels[key], typeof leaf, key);
    if (typeof leaf !== "string") {
      assert.deepEqual(Object.keys(english).filter((form) => form !== "one" && form !== "other"), [], key);
      assert.deepEqual(Object.keys(ukrainian).sort(), ["few", "many", "one", "other"], key);
    }
    const expected = placeholders(english.other!);
    for (const [form, text] of Object.entries(ukrainian)) assert.deepEqual(placeholders(text), expected, `${key}.${form}`);
    for (const [form, text] of Object.entries(english)) assert.deepEqual(placeholders(text), expected, `${key}.${form}`);
  }
});

test("the @fm/ui fallback is the English library catalog, word for word", () => {
  assert.deepEqual(DEFAULT_LABELS, labels);
});

test("every key @fm/ui reads is in the library catalog", () => {
  const read = new Set<string>();
  for (const { file, text } of sources) {
    for (const match of text.matchAll(KEY)) {
      const key = match[1]!;
      if (key.endsWith(".")) continue;
      read.add(key);
      assert.ok(Object.hasOwn(labels, key), `${path.relative(repo, file)} reads ${key}, which is not in catalog/ui`);
    }
  }
  const topics = sources.some(({ text }) => text.includes(`\`${TOPIC_PREFIX}\${`));
  for (const key of Object.keys(labels)) {
    const used = read.has(key) || (topics && key.startsWith(TOPIC_PREFIX));
    assert.ok(used, `catalog/ui has ${key}, which @fm/ui never reads`);
  }
});

test("every file that reads a label takes it from useUiTranslate", () => {
  for (const { file, text } of sources) {
    if (!/\b(tLabel|tr)\(/.test(text) || file.endsWith("labels.tsx")) continue;
    assert.match(text, /= useUiTranslate\(\)|: UiTranslate\b/, path.relative(repo, file));
  }
});

test("every notification topic the service sends has a label in both languages", () => {
  const go = readFileSync(path.join(repo, "services/notifications/internal/topics/topics.go"), "utf8");
  const keys = [...go.matchAll(/^\s+\w+\s+= "([a-z]+(?:\.[a-z]+)+)"$/gm)].map((match) => match[1]!);
  const domains = [...go.matchAll(/Domain: "(\w+)"/g)].map((match) => match[1]!);
  assert.ok(keys.length > 0 && domains.length > 0);
  for (const topic of [...keys, ...domains]) {
    assert.ok(Object.hasOwn(labels, `${TOPIC_PREFIX}${topic}`), topic);
    assert.ok(Object.hasOwn(ukLabels, `${TOPIC_PREFIX}${topic}`), topic);
  }
});

test("library labels live only in the library catalog", () => {
  const elsewhere = [...Object.keys(words), ...Object.keys(errors)].filter((key) => Object.hasOwn(labels, key));
  assert.deepEqual(elsewhere, []);
});

test("an app's shared words include every library label", () => {
  const merged = withShared({ en: {}, uk: {} });
  for (const key of Object.keys(labels)) {
    assert.deepEqual(merged.en[key as keyof typeof merged.en], labels[key], key);
    assert.deepEqual(merged.uk[key as keyof typeof merged.uk], ukLabels[key], key);
  }
});
