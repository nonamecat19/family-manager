import { describe, expect, it } from "vitest";

import { TAB_BAR, tabBarMetrics } from "./tabBar.ts";

const ITEM_PADDING = 5;
const ICON_BOX = 28;

describe("tab bar metrics", () => {
  it("leaves room for a whole label line under the icon", () => {
    const inner = TAB_BAR.height - TAB_BAR.paddingTop - TAB_BAR.paddingBottom - TAB_BAR.borderTopWidth;
    expect(inner).toBeGreaterThanOrEqual(ITEM_PADDING + ICON_BOX + TAB_BAR.labelLineHeight + ITEM_PADDING);
  });

  it("gives the label a line height that holds its font size", () => {
    expect(TAB_BAR.labelLineHeight).toBeGreaterThanOrEqual(TAB_BAR.labelFontSize * 1.2);
  });
});

describe("tab bar at larger font sizes", () => {
  it("is unchanged at the default font size without an inset", () => {
    expect(tabBarMetrics(1, 0)).toEqual({
      height: TAB_BAR.height,
      paddingBottom: TAB_BAR.paddingBottom,
      labelScale: 1,
      scaledLabel: false,
    });
  });

  it("keeps the labels above the gesture bar", () => {
    const metrics = tabBarMetrics(1, 24);
    expect(metrics.paddingBottom).toBe(TAB_BAR.paddingBottom + 24);
    expect(metrics.height - metrics.paddingBottom).toBe(TAB_BAR.height - TAB_BAR.paddingBottom);
  });

  it("grows by the scaled label line and caps the label scale", () => {
    for (const fontScale of [1.3, 2, 3]) {
      const metrics = tabBarMetrics(fontScale, 0);
      expect(metrics.labelScale).toBe(Math.min(fontScale, TAB_BAR.labelMaxScale));
      expect(metrics.scaledLabel).toBe(true);
      const inner = metrics.height - TAB_BAR.paddingTop - metrics.paddingBottom - TAB_BAR.borderTopWidth;
      expect(inner).toBeGreaterThanOrEqual(
        ITEM_PADDING + ICON_BOX + TAB_BAR.labelLineHeight * metrics.labelScale + ITEM_PADDING,
      );
    }
  });
});
