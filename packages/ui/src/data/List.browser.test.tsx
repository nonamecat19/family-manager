import { Component, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { Text } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";

import { organicTheme } from "@fm/theme";

import { ScrollArea } from "../layout/ScrollArea.tsx";
import { NESTED_LIST } from "../layout/scrollOwner.ts";
import { Overlay } from "../overlays/Overlay.tsx";
import { ThemeProvider } from "../theme.tsx";
import { List } from "./List.tsx";

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  root?.unmount();
  root = null;
  host?.remove();
  host = null;
  vi.restoreAllMocks();
});

class Catch extends Component<{ children: ReactNode; onError: (error: Error) => void }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: Error) {
    this.props.onError(error);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

function mount(tree: ReactNode): Error[] {
  const errors: Error[] = [];
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  host = document.createElement("div");
  document.body.appendChild(host);
  flushSync(() => {
    root = createRoot(host!);
    root.render(
      createElement(ThemeProvider, {
        theme: organicTheme,
        children: createElement(Catch, { onError: (error: Error) => errors.push(error), children: tree }),
      }),
    );
  });
  return errors;
}

const list = (key: string) =>
  createElement(List<string>, {
    key,
    items: ["a", "b"],
    keyOf: (item: string) => item,
    renderItem: (item: string) => createElement(Text, null, item),
  });

describe("List", () => {
  it("refuses to render inside a ScrollArea", () => {
    const errors = mount(createElement(ScrollArea, { children: list("inner") }));
    expect(errors.map((error) => error.message)).toEqual([NESTED_LIST]);
  });

  it("refuses to render inside another List", () => {
    const outer = createElement(List<string>, {
      items: ["only"],
      keyOf: (item: string) => item,
      renderItem: () => list("nested"),
    });
    const errors = mount(outer);
    expect(errors.map((error) => error.message)).toEqual([NESTED_LIST]);
  });

  it("renders inside a sheet opened from a ScrollArea", async () => {
    const sheet = createElement(Overlay, { visible: true, onClose: () => undefined, label: "Pick", placement: "bottom", children: list("sheet") });
    const errors = mount(createElement(ScrollArea, { children: sheet }));
    expect(errors).toEqual([]);
    await expect.poll(() => document.querySelector("[role=dialog]")?.textContent ?? "").toContain("b");
  });

  it("renders on its own and inside a horizontal strip", () => {
    const errors = mount(createElement(ScrollArea, { horizontal: true, children: list("strip") }));
    expect(errors).toEqual([]);
    expect(host?.textContent).toContain("a");
  });
});
