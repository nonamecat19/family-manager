import { describe, expect, it } from "vitest";

import { TAB_BAR } from "./tabBar.ts";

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
