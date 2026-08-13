import assert from "node:assert/strict";
import test from "node:test";

import { hexToHsv, hsvToHex, normalizeColor, PRESET_COLORS } from "./colors.ts";

test("picker colors round trip through HSV", () => {
  for (const preset of PRESET_COLORS) {
    const hsv = hexToHsv(preset.hex);
    assert.equal(hsvToHex(hsv.hue, hsv.saturation, hsv.value), preset.hex);
  }
});

test("custom colors normalize and reject malformed values", () => {
  assert.equal(normalizeColor(" 7b2fc0 "), "#7B2FC0");
  assert.throws(() => normalizeColor("blue"));
});
