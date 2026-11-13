import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const SDK = resolve(SRC, "../../../sdk/typescript/src");
const OPTIONAL_SDK = ["capture/v1/capture_pb", "finance/v1/finance_pb", "recipes/v1/recipes_pb"];

function runtimeSpecifiers(source: string): string[] {
  const specifiers: string[] = [];
  const statement = /(?:^|\n)\s*(import|export)\s+(type\s+)?([\s\S]*?)\s*from\s*["']([^"']+)["']|(?:^|\n)\s*import\s*["']([^"']+)["']/g;
  for (const match of source.matchAll(statement)) {
    if (match[5]) {
      specifiers.push(match[5]);
      continue;
    }
    if (match[2]) continue;
    const clause = (match[3] ?? "").trim();
    if (clause.startsWith("{") && clause.endsWith("}")) {
      const names = clause.slice(1, -1).split(",").map((name) => name.trim()).filter(Boolean);
      if (names.length > 0 && names.every((name) => name.startsWith("type "))) continue;
    }
    if (match[4]) specifiers.push(match[4]);
  }
  return specifiers;
}

function resolveLocal(from: string, specifier: string): string | null {
  if (specifier.startsWith("@fm/sdk/")) return join(SDK, `${specifier.slice("@fm/sdk/".length)}.ts`);
  if (!specifier.startsWith(".")) return null;
  const base = resolve(dirname(from), specifier);
  const found = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find(
    (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
  );
  assert.ok(found, `cannot resolve ${specifier} from ${from}`);
  return found;
}

function runtimeGraph(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (file.startsWith(SDK)) continue;
    for (const specifier of runtimeSpecifiers(readFileSync(file, "utf8"))) {
      const next = resolveLocal(file, specifier);
      if (next) queue.push(next);
    }
  }
  return seen;
}

function optionalSdkIn(entry: string): string[] {
  const graph = [...runtimeGraph(join(SRC, entry))];
  return OPTIONAL_SDK.filter((module) => graph.includes(join(SDK, `${module}.ts`)));
}

test("the root entry loads no capture, finance or recipes descriptors at runtime", () => {
  assert.deepEqual(optionalSdkIn("index.ts"), []);
});

test("the notes subpaths load no capture, finance or recipes descriptors at runtime", () => {
  assert.deepEqual(optionalSdkIn("noteJournal.ts"), []);
  assert.deepEqual(optionalSdkIn("widgetNotes.ts"), []);
});

test("each service subpath registers the clients it uses", () => {
  assert.deepEqual(optionalSdkIn("convert.ts"), ["finance/v1/finance_pb"]);
  assert.deepEqual(optionalSdkIn("financeHooks.ts"), ["finance/v1/finance_pb"]);
  assert.deepEqual(optionalSdkIn("recipes.ts"), ["recipes/v1/recipes_pb"]);
  assert.deepEqual(optionalSdkIn("capture/index.ts"), ["capture/v1/capture_pb", "finance/v1/finance_pb"]);
  assert.deepEqual(optionalSdkIn("services/index.ts"), OPTIONAL_SDK);
});

test("the type-only import parser keeps value imports and drops type imports", () => {
  assert.deepEqual(
    runtimeSpecifiers('import type { A } from "a";\nimport { type B } from "b";\nimport { C, type D } from "c";\nexport type { E } from "e";\nexport { F } from "f";\nimport "g";'),
    ["c", "f", "g"],
  );
});
