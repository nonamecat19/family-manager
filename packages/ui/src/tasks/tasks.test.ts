import { describe, expect, it } from "vitest";

import { clampReminder, DIFFICULTY_CHOICES, difficultyLevel, memberInitials, shownPriority, toggleAssignee, visibleAssignees, type TaskPriority } from "./types.ts";
import { tasksSideBySide } from "./workspace.ts";

describe("tasks blocks", () => {
  it("shows a badge only for priorities that differ from the default", () => {
    const all: TaskPriority[] = ["none", "low", "medium", "high", "urgent"];
    expect(all.filter(shownPriority)).toEqual(["low", "high", "urgent"]);
  });

  it("ranks difficulty from unset to hard", () => {
    expect(DIFFICULTY_CHOICES.map(difficultyLevel)).toEqual([0, 1, 2, 3]);
    expect(difficultyLevel(undefined)).toBe(0);
  });

  it("puts the list and the open task side by side from 1024 px", () => {
    expect(tasksSideBySide(1024)).toBe(true);
    expect(tasksSideBySide(1440)).toBe(true);
    expect(tasksSideBySide(390)).toBe(false);
    expect(tasksSideBySide(1024, "tabs")).toBe(false);
  });

  it("takes two upper-case letters for initials", () => {
    expect(memberInitials(" olena ")).toBe("OL");
    expect(memberInitials("я")).toBe("Я");
  });

  it("adds and removes an assignee without touching the others", () => {
    expect(toggleAssignee(["a", "b"], "c")).toEqual(["a", "b", "c"]);
    expect(toggleAssignee(["a", "b", "c"], "b")).toEqual(["a", "c"]);
  });

  it("caps the stack at three and counts the rest", () => {
    expect(visibleAssignees([1, 2, 3, 4, 5])).toEqual({ shown: [1, 2, 3], more: 2 });
    expect(visibleAssignees([1])).toEqual({ shown: [1], more: 0 });
  });

  it("keeps a reminder inside its range", () => {
    expect(clampReminder(-1, 0, 30)).toBe(0);
    expect(clampReminder(31, 0, 30)).toBe(30);
    expect(clampReminder(3, 0, 30)).toBe(3);
  });
});
