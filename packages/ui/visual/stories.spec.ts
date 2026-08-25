import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

interface Entry {
  id: string;
  type: string;
  tags?: string[];
}

const index = JSON.parse(readFileSync(new URL("../storybook-static/index.json", import.meta.url), "utf8")) as {
  entries: Record<string, Entry>;
};
const stories = Object.values(index.entries).filter((entry) => entry.type === "story" && !entry.tags?.includes("no-visual"));
const schemes = ["light", "dark"] as const;
const widths = { phone: 390, desktop: 1240 } as const;

test("the story index lists stories", () => {
  expect(stories.length).toBeGreaterThan(0);
});

for (const story of stories) {
  for (const scheme of schemes) {
    for (const [size, width] of Object.entries(widths)) {
      test(`${story.id} ${scheme} ${size}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`/iframe.html?id=${story.id}&viewMode=story&globals=scheme:${scheme}`);
        const root = page.locator("#storybook-root");
        await expect(root).not.toBeEmpty();
        await page.evaluate(() => document.fonts.ready);
        await expect(root).toHaveScreenshot(`${story.id}-${scheme}-${size}.png`);
      });
    }
  }
}
