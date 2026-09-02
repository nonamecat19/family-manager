import { createElement } from "react";
import { View } from "react-native";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { organicTheme } from "@fm/theme";

import { ThemeProvider } from "../theme.tsx";

import { AppShell, type ShellItem } from "./AppShell.tsx";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  host = document.createElement("div");
  host.style.height = "480px";
  host.style.display = "flex";
  document.body.appendChild(host);
});

afterEach(() => {
  root?.unmount();
  root = null;
  host?.remove();
  host = null;
});

const items: ShellItem[] = [
  { key: "all", label: "All notes", icon: "notebook" },
  { key: "settings", label: "Налаштування", icon: "gear" },
];

function mount() {
  root = createRoot(host!);
  flushSync(() => root!.render(createElement(ThemeProvider, { theme: organicTheme, children: createElement(AppShell, { title: "Notes", items, current: "all", onSelect: () => {}, layout: "rail", children: createElement(View, { testID: "raised", style: { zIndex: 5, width: 400, height: 400, backgroundColor: organicTheme.surface } }) }) })));
}

const tips = () => document.querySelectorAll('[data-testid="shell-rail-tip"]');

it("names every rail item in full and shows its label on hover or keyboard focus", async () => {
  mount();
  const settings = document.querySelector<HTMLElement>('[data-testid="shell-nav-settings"]')!;
  expect(settings.getAttribute("aria-label")).toBe("Налаштування");
  expect(settings.textContent).toBe("");
  expect(tips()).toHaveLength(0);
  await userEvent.hover(settings);
  await expect.poll(() => tips()).toHaveLength(1);
  const tip = tips()[0]!;
  expect(tip.textContent).toBe("Налаштування");
  expect(tip.getBoundingClientRect().left).toBeGreaterThanOrEqual(settings.getBoundingClientRect().right);
  expect(tip.getBoundingClientRect().height).toBeLessThan(40);
  expect(tip.closest('[aria-hidden="true"]')).not.toBeNull();
  const box = tip.getBoundingClientRect();
  expect(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest('[data-testid="shell-rail-tip"]')).toBe(tip);
  await userEvent.hover(tip);
  expect(tips()).toHaveLength(1);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => tips()).toHaveLength(0);
  await userEvent.unhover(settings);
  await userEvent.click(settings);
  await userEvent.unhover(settings);
  await expect.poll(() => tips()).toHaveLength(0);
  await userEvent.keyboard("{Shift}");
  if (document.activeElement === settings) await expect.poll(() => tips()[0]?.textContent).toBe("Налаштування");
  document.querySelector<HTMLElement>('[data-testid="shell-nav-all"]')!.focus();
  await expect.poll(() => tips()).toHaveLength(1);
});
