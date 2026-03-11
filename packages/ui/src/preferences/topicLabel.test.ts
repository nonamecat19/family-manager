import { describe, expect, it } from "vitest";

import { defaultUiTranslate } from "../labels.tsx";
import { topicLabel } from "./topicLabel.ts";

describe("topicLabel", () => {
  it("uses the catalog label of a known topic", () => {
    expect(topicLabel(defaultUiTranslate, "notes.comment.added")).toBe("Someone comments on your note");
  });

  it("keeps two unknown topics apart", () => {
    const first = topicLabel(defaultUiTranslate, "finance.loan.due");
    const second = topicLabel(defaultUiTranslate, "finance.goal.reached");
    expect(first).toBe("Other notifications (finance.loan.due)");
    expect(second).not.toBe(first);
  });
});
