import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { AA_TEXT_CONTRAST, contrastRatio } from "./contrast.ts";
import { renderWidgetPalettes, widgetPalettes } from "./widgets.ts";

test('the widget palette file is up to date with the tokens (run "just theme-presets")', () => {
  const onDisk = readFileSync(new URL("../../widgets/src/palette.json", import.meta.url), "utf8");
  assert.equal(onDisk, renderWidgetPalettes());
});

for (const [scheme, palette] of Object.entries(widgetPalettes)) {
  test(`${scheme} widget text meets AA on its backgrounds`, () => {
    const { background, surface, title, text, muted, buttonBackground, buttonText } = palette;
    const pairs = [
      [title, background],
      [text, background],
      [text, surface],
      [muted, background],
      [muted, surface],
      [buttonText, buttonBackground],
    ] as const;
    for (const [fg, bg] of pairs) {
      assert.ok(contrastRatio(fg, bg) >= AA_TEXT_CONTRAST, `${fg} on ${bg}`);
    }
  });
}
