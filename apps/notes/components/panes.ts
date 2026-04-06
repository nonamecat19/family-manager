export const DESKTOP_MIN_WIDTH = 1024;

export const PANE = {
  rail: 236,
  list: 322,
  panel: 280,
  minColumn: 460,
} as const;

export type SidePanel = "none" | "comments" | "history";

export interface PaneFit {
  desktop: boolean;
  rail: boolean;
  list: boolean;
  panel: SidePanel;
  focus: boolean;
}

export function fitPanes(width: number, onNote: boolean, focus: boolean, panel: SidePanel): PaneFit {
  if (width < DESKTOP_MIN_WIDTH) return { desktop: false, rail: false, list: false, panel: "none", focus: false };
  if (!onNote) return { desktop: true, rail: true, list: true, panel: "none", focus: false };
  if (focus) return { desktop: true, rail: false, list: false, panel: "none", focus: true };
  let spare = width - PANE.rail - PANE.minColumn;
  const shown = panel !== "none" && spare >= PANE.panel ? panel : "none";
  if (shown !== "none") spare -= PANE.panel;
  return { desktop: true, rail: true, list: spare >= PANE.list, panel: shown, focus: false };
}

export const FULL_TOOLBAR_MIN = 760;

export function noteColumn(width: number, fit: PaneFit): number {
  return width - (fit.rail ? PANE.rail : 0) - (fit.list ? PANE.list : 0) - (fit.panel === "none" ? 0 : PANE.panel);
}

export function compactToolbar(width: number, fit: PaneFit): boolean {
  return fit.desktop && !fit.focus && noteColumn(width, fit) < FULL_TOOLBAR_MIN;
}
