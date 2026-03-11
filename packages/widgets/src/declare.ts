export type WidgetSizeName = "2x1" | "2x2" | "4x1" | "4x2" | "4x3" | "4x4";
export type WidgetPlatform = "android" | "ios";
export type IosFamily = "systemSmall" | "systemMedium" | "systemLarge";

export interface AndroidCells {
  cols: number;
  rows: number;
}

export interface WidgetDeclaration {
  id: string;
  kind: string;
  sizes: readonly WidgetSizeName[];
  deepLink: string;
}

export interface WidgetSet {
  scheme: string;
  widgets: readonly WidgetDeclaration[];
}

const IOS_FAMILY: Record<WidgetSizeName, IosFamily> = {
  "2x1": "systemSmall",
  "2x2": "systemSmall",
  "4x1": "systemMedium",
  "4x2": "systemMedium",
  "4x3": "systemLarge",
  "4x4": "systemLarge",
};

const ANDROID_CELLS: Record<WidgetSizeName, AndroidCells> = {
  "2x1": { cols: 2, rows: 1 },
  "2x2": { cols: 2, rows: 2 },
  "4x1": { cols: 4, rows: 1 },
  "4x2": { cols: 4, rows: 2 },
  "4x3": { cols: 4, rows: 3 },
  "4x4": { cols: 4, rows: 4 },
};

const CELL_DP = 70;
const CELL_INSET_DP = 30;

function cellsForDp(dp: number): number {
  if (!Number.isFinite(dp) || dp <= 0) return 1;
  return Math.max(1, Math.floor((dp + CELL_INSET_DP) / CELL_DP));
}

export function cellsForSize(widthDp: number, heightDp: number): AndroidCells {
  return { cols: cellsForDp(widthDp), rows: cellsForDp(heightDp) };
}

export function dpForCells(cells: number): number {
  return cells * CELL_DP - CELL_INSET_DP;
}

export function isWidgetSizeName(value: string): value is WidgetSizeName {
  return Object.hasOwn(IOS_FAMILY, value);
}

export function iosFamilyFor(size: string): IosFamily | null {
  return isWidgetSizeName(size) ? IOS_FAMILY[size] : null;
}

export function androidCellsFor(size: string): AndroidCells | null {
  return isWidgetSizeName(size) ? ANDROID_CELLS[size] : null;
}

export function iosFamilies(sizes: readonly string[]): IosFamily[] {
  const families = new Set<IosFamily>();
  for (const size of sizes) {
    const family = iosFamilyFor(size);
    if (family) families.add(family);
  }
  return [...families];
}

export function androidSizes(sizes: readonly string[]): WidgetSizeName[] {
  return sizes.filter(isWidgetSizeName);
}

export function platformSizes(
  platform: WidgetPlatform,
  sizes: readonly string[],
): string[] {
  return platform === "ios" ? iosFamilies(sizes) : androidSizes(sizes);
}

export function widgetRoute(set: WidgetSet, id: string): string | null {
  const widget = set.widgets.find((w) => w.id === id);
  if (!widget) return null;
  const path = widget.deepLink.replace(/^\/+/, "");
  return `${set.scheme}://${path}`;
}

export function declareWidgets(set: WidgetSet): WidgetSet {
  const seen = new Set<string>();
  for (const widget of set.widgets) {
    if (!widget.id) throw new Error("widget id must not be empty");
    if (seen.has(widget.id)) {
      throw new Error(`duplicate widget id "${widget.id}"`);
    }
    seen.add(widget.id);
    if (widget.sizes.length === 0) {
      throw new Error(`widget "${widget.id}" declares no sizes`);
    }
    for (const size of widget.sizes) {
      if (!isWidgetSizeName(size)) {
        throw new Error(`widget "${widget.id}" has unknown size "${size}"`);
      }
    }
  }
  return { scheme: set.scheme, widgets: [...set.widgets] };
}
