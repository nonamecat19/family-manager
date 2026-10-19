import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { Text } from "react-native";
import { afterEach, describe, expect, it } from "vitest";

import { organicTheme } from "@fm/theme";

import { Sheet } from "./surfaces.tsx";
import { ThemeProvider } from "./theme.tsx";

let root: Root | null = null;

afterEach(() => {
  root?.unmount();
  root = null;
});

describe("Sheet", () => {
  it("names its dialog after the title", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    flushSync(() => {
      root = createRoot(host);
      const sheet = createElement(Sheet, {
        visible: true,
        onClose: () => undefined,
        title: "Plan this recipe",
        children: createElement(Text, null, "Body"),
      });
      root.render(createElement(ThemeProvider, { theme: organicTheme, children: sheet }));
    });
    await expect.poll(() => document.querySelector("[role=dialog]")).not.toBeNull();
    const dialog = document.querySelector("[role=dialog]")!;
    expect(dialog.getAttribute("aria-label")).toBe("Plan this recipe");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    host.remove();
  });
});
