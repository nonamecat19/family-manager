import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { optimize } from "../../../tools/ui-stories/optimize-screenshots.mjs";
import { decode, samePixels } from "../../../tools/ui-stories/png.mjs";
import { variants } from "../../../tools/ui-stories/visual-variants.mjs";

interface Entry {
  id: string;
  type: string;
  tags?: string[];
}

const index = JSON.parse(readFileSync(new URL("../storybook-static/index.json", import.meta.url), "utf8")) as {
  entries: Record<string, Entry>;
};
const stories = Object.values(index.entries).filter((entry) => entry.type === "story");

function renderPhase(): string | undefined {
  const preview = (globalThis as { __STORYBOOK_PREVIEW__?: { currentRender?: { phase?: string } } }).__STORYBOOK_PREVIEW__;
  return preview?.currentRender?.phase;
}

test("the story index lists stories", () => {
  expect(stories.length).toBeGreaterThan(0);
});

for (const story of stories) {
  for (const { scheme, size, width, name } of variants(story)) {
    test(`${story.id} ${scheme} ${size}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/iframe.html?id=${story.id}&viewMode=story&globals=scheme:${scheme}`);
      await expect.poll(() => page.evaluate(renderPhase), { timeout: 15_000 }).toBe("finished");
      await expect(page.locator("#storybook-root > *").first()).toBeAttached();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot(name, { fullPage: true });
      const actual = await page.screenshot({ fullPage: true, animations: "disabled", scale: "css", path: test.info().outputPath(name) });
      const file = new URL(`./__screenshots__/${name}`, import.meta.url);
      const same = samePixels(decode(actual), decode(readFileSync(file)));
      expect(same, `${name} differs on thin edges; if intended, run just ui-visual --update-snapshots=all`).toBe(true);
      if (test.info().config.updateSnapshots !== "none") optimize(file);
    });
  }
}
