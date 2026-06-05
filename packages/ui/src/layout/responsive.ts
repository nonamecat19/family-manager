import { useSyncExternalStore } from "react";
import { Dimensions } from "react-native";

import { breakpoint, spacing, type SpacingToken } from "@fm/theme";

export type Breakpoint = "base" | keyof typeof breakpoint;
export type Responsive<T extends string | number> = T | { base: T; tablet?: T; desktop?: T };
export type Space = "none" | SpacingToken;

function subscribe(onChange: () => void) {
  const subscription = Dimensions.addEventListener("change", onChange);
  return () => subscription.remove();
}

function current(): Breakpoint {
  const { width } = Dimensions.get("window");
  if (width >= breakpoint.desktop) return "desktop";
  return width >= breakpoint.tablet ? "tablet" : "base";
}

export function useBreakpoint(): Breakpoint {
  return useSyncExternalStore(subscribe, current, () => "base");
}

export function pick<T extends string | number>(value: Responsive<T>, at: Breakpoint): T {
  if (typeof value !== "object") return value;
  if (at === "base") return value.base;
  return (at === "desktop" ? value.desktop : undefined) ?? value.tablet ?? value.base;
}

export function space(value: Responsive<Space>, at: Breakpoint): number {
  const token = pick(value, at);
  return token === "none" ? 0 : spacing[token];
}
