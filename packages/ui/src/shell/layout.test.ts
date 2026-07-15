import { describe, expect, it } from "vitest";

import { isApplePlatform, shortcutLabel } from "./keys.ts";
import { listFits, shellLayout } from "./layout.ts";

describe("shellLayout", () => {
  it("uses tabs on phones, a rail on tablets and a sidebar on desktop", () => {
    expect(shellLayout(390)).toBe("tabs");
    expect(shellLayout(767)).toBe("tabs");
    expect(shellLayout(768)).toBe("rail");
    expect(shellLayout(1023)).toBe("rail");
    expect(shellLayout(1024)).toBe("sidebar");
  });

  it("shows the list pane only when the main column keeps its minimum width", () => {
    expect(listFits(390, "tabs")).toBe(false);
    expect(listFits(1024, "sidebar")).toBe(true);
    expect(listFits(1017, "sidebar")).toBe(false);
    expect(listFits(866, "rail")).toBe(true);
    expect(listFits(865, "rail")).toBe(false);
    expect(listFits(1290, "sidebar", 268)).toBe(true);
    expect(listFits(1285, "sidebar", 268)).toBe(false);
    expect(listFits(782, "sidebar", 0, true)).toBe(true);
  });
});

describe("shortcutLabel", () => {
  it("shows the command key on Apple platforms and Ctrl elsewhere", () => {
    expect(shortcutLabel("k", true)).toBe("⌘K");
    expect(shortcutLabel("n", false)).toBe("Ctrl+N");
    expect(isApplePlatform("MacIntel")).toBe(true);
    expect(isApplePlatform("Linux x86_64")).toBe(false);
    expect(isApplePlatform("Win32")).toBe(false);
  });
});
