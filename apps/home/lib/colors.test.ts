import assert from "node:assert/strict";
import test from "node:test";

import { normalizeColor } from "./colors.ts";

test("custom colors normalize and reject malformed values", () => {
  assert.equal(normalizeColor(" 7b2fc0 "), "#7B2FC0");
  assert.throws(() => normalizeColor("blue"));
});
