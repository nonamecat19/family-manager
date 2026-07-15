import { breakpoint } from "@fm/theme";

export type ShellLayout = "tabs" | "rail" | "sidebar";

export const SHELL_PANE = { sidebar: 236, rail: 84, list: 322, minColumn: 460 } as const;

export const PALETTE_SHORTCUT = "k";

export function shellLayout(width: number): ShellLayout {
  if (width >= breakpoint.desktop) return "sidebar";
  return width >= breakpoint.tablet ? "rail" : "tabs";
}

export function listFits(width: number, layout: ShellLayout, reserve = 0, bare = false): boolean {
  if (layout === "tabs") return false;
  const nav = bare ? 0 : layout === "sidebar" ? SHELL_PANE.sidebar : SHELL_PANE.rail;
  return width - nav - reserve - SHELL_PANE.list >= SHELL_PANE.minColumn;
}
