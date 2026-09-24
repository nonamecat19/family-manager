import assert from "node:assert/strict";
import { test } from "node:test";

import type { Block } from "@fm/sdk/notes/v1/notes_pb";

import { en } from "../i18n/translations/en.ts";
import { uk } from "../i18n/translations/uk.ts";
import { TEMPLATES, duplicateBlocks, templateLines } from "./templates.ts";

test("the five built-in templates are written in both languages", () => {
  assert.deepEqual(
    TEMPLATES.map((template) => template.id),
    ["trip", "doctor", "repair", "guests", "contacts"],
  );
  for (const catalog of [en, uk]) {
    for (const template of TEMPLATES) {
      const title = catalog[template.title];
      const lines = templateLines(template, (key) => String(catalog[key]));
      assert.ok(typeof title === "string" && title !== "");
      assert.ok(lines.every((line) => line.text !== "" && line.text !== "undefined"));
    }
  }
});

test("a duplicate has its own ids and carries no conflict marks", () => {
  const source = [{ id: "a", text: "x", revision: 4, conflictOfBlockId: "b", conflictOfTitle: true }] as Block[];
  const [copy] = duplicateBlocks(source, () => "new");
  assert.deepEqual(
    [copy?.id, copy?.text, copy?.revision, copy?.conflictOfBlockId, copy?.conflictOfTitle],
    ["new", "x", 0, "", false],
  );
});
