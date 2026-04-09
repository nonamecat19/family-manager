import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

interface Entry {
  id: string;
  type: string;
}

const index = JSON.parse(readFileSync(new URL("../storybook-static/index.json", import.meta.url), "utf8")) as {
  entries: Record<string, Entry>;
};
const stories = Object.values(index.entries).filter((entry) => entry.type === "story");
const schemes = ["light", "dark"] as const;
const widths = { phone: 390, desktop: 1240 } as const;

function renderPhase(): string | undefined {
  const preview = (globalThis as { __STORYBOOK_PREVIEW__?: { currentRender?: { phase?: string } } }).__STORYBOOK_PREVIEW__;
  return preview?.currentRender?.phase;
}

test("the story index lists stories", () => {
  expect(stories.length).toBeGreaterThan(0);
});

for (const story of stories) {
  for (const scheme of schemes) {
    for (const [size, width] of Object.entries(widths)) {
      test(`${story.id} ${scheme} ${size}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`/iframe.html?id=${story.id}&viewMode=story&globals=scheme:${scheme}`);
        await expect.poll(() => page.evaluate(renderPhase), { timeout: 15_000 }).toBe("finished");
        await expect(page.locator("#storybook-root > *").first()).toBeAttached();
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await page.evaluate(() => document.fonts.ready);
        const name = `${story.id}-${scheme}-${size}.png`;
        await expect(page).toHaveScreenshot(name, { fullPage: true });
        const actual = await page.screenshot({ fullPage: true, animations: "disabled", scale: "css", path: test.info().outputPath(name) });
        const recorded = readFileSync(new URL(`./__screenshots__/${name}`, import.meta.url));
        expect(actual.equals(recorded), `${name} differs on thin edges; if intended, run just ui-visual --update-snapshots=all`).toBe(true);
      });
    }
  }
}
