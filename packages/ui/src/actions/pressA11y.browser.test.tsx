import { createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { Pressable, Text, type AccessibilityRole } from "react-native";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { pressA11y, type PressState } from "./pressA11y.ts";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
});

afterEach(() => {
  root?.unmount();
  root = null;
  host?.remove();
  host = null;
});

type Kind = "selected" | "checked" | "expanded";

function mount(role: AccessibilityRole, kind: Kind, extra: PressState = {}) {
  let presses = 0;
  function Toggle() {
    const [on, setOn] = useState(false);
    const toggle = () => {
      presses += 1;
      setOn((value) => !value);
    };
    return createElement(
      Pressable,
      { testID: "target", accessibilityLabel: "Target", onPress: toggle, disabled: extra.disabled, ...pressA11y(role, { [kind]: on, ...extra }, toggle) },
      createElement(Text, null, "Target"),
    );
  }
  flushSync(() => {
    root = createRoot(host!);
    root.render(createElement(Toggle));
  });
  const element = host!.querySelector<HTMLElement>("[data-testid=target]")!;
  return { element, presses: () => presses };
}

const cases: { role: AccessibilityRole; kind: Kind; attribute: string }[] = [
  { role: "tab", kind: "selected", attribute: "aria-selected" },
  { role: "checkbox", kind: "checked", attribute: "aria-checked" },
  { role: "radio", kind: "checked", attribute: "aria-checked" },
  { role: "button", kind: "selected", attribute: "aria-pressed" },
  { role: "button", kind: "expanded", attribute: "aria-expanded" },
];

describe("pressA11y", () => {
  for (const { role, kind, attribute } of cases) {
    it(`a ${role} exposes ${kind} as ${attribute} and toggles with Space and Enter`, async () => {
      const { element, presses } = mount(role, kind);
      expect(element.getAttribute("role")).toBe(role);
      expect(element.getAttribute(attribute)).toBe("false");
      element.focus();
      await userEvent.keyboard(" ");
      await expect.poll(() => element.getAttribute(attribute)).toBe("true");
      await userEvent.keyboard("{Enter}");
      await expect.poll(() => element.getAttribute(attribute)).toBe("false");
      expect(presses()).toBe(2);
    });
  }

  it("keeps Enter on a checkbox from reaching an editor around it", () => {
    const { element } = mount("checkbox", "checked");
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    element.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
  });

  it("never puts aria-selected or aria-checked on a button", () => {
    const { element } = mount("button", "selected");
    expect(element.hasAttribute("aria-selected")).toBe(false);
    expect(element.hasAttribute("aria-checked")).toBe(false);
  });

  it("the current item of a list says so without claiming to be pressed", () => {
    flushSync(() => {
      root = createRoot(host!);
      root.render(createElement(Pressable, { testID: "row", accessibilityLabel: "Row", ...pressA11y("button", { current: true }) }));
    });
    const row = host!.querySelector<HTMLElement>("[data-testid=row]")!;
    expect(row.getAttribute("aria-current")).toBe("true");
    expect(row.hasAttribute("aria-pressed")).toBe(false);
  });

  it("a disabled control says so and ignores Space", async () => {
    const { element, presses } = mount("checkbox", "checked", { disabled: true });
    expect(element.getAttribute("aria-disabled")).toBe("true");
    element.focus();
    await userEvent.keyboard(" ");
    expect(presses()).toBe(0);
  });
});
