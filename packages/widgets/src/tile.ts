import { cellsForSize } from "./declare.ts";
import type { SnapshotJson, WidgetSnapshot } from "./snapshot.ts";

export const REFRESH_CLICK_ACTION = "FM_REFRESH";

export interface TileButton {
  label: string;
  uri?: string;
  action?: string;
  data?: Record<string, string>;
}

export interface TileRow {
  key: string;
  title: string;
  detail?: string;
  uri?: string;
  button?: TileButton;
  badges?: string[];
  assignees?: string[];
  group?: string;
}

export interface TileCount {
  key: string;
  label: string;
  value: number;
}

export interface TileContent {
  heading?: string;
  rows: TileRow[];
  counts?: TileCount[];
}

export interface TileLabels {
  signIn: string;
  errorTitle: string;
  retry: string;
  emptyTitle: string;
  emptyBody: string;
  updatedAt: (time: string) => string;
}

export interface TileStatus {
  heading: string;
  body?: string;
}

export interface TileModel {
  title: string;
  uri: string;
  status: TileStatus | null;
  heading: string | null;
  rows: TileRow[];
  counts: TileCount[];
  buttons: TileButton[];
  footer: string | null;
  adaptive: boolean;
}

export interface TileOptions {
  title: string;
  uri: string;
  snapshot: WidgetSnapshot | null;
  labels: TileLabels;
  content: (data: SnapshotJson) => TileContent | null;
  buttons?: TileButton[];
  formatTime?: (date: Date) => string;
  adaptive?: boolean;
}

export function clockTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function buildTile(options: TileOptions): TileModel {
  const { title, uri, snapshot, labels } = options;
  const base: TileModel = {
    title,
    uri,
    status: null,
    heading: null,
    rows: [],
    counts: [],
    buttons: [],
    footer: null,
    adaptive: options.adaptive ?? false,
  };
  const retry: TileButton = { label: labels.retry, action: REFRESH_CLICK_ACTION };

  if (snapshot?.state === "signedOut") {
    return { ...base, status: { heading: labels.signIn } };
  }
  if (!snapshot || snapshot.state === "error") {
    return { ...base, status: { heading: labels.errorTitle }, buttons: [retry] };
  }

  const footer = labels.updatedAt(
    (options.formatTime ?? clockTime)(new Date(snapshot.refreshedAt)),
  );
  const buttons = options.buttons ?? [];
  const content = snapshot.data === null ? null : options.content(snapshot.data);
  const counts = content?.counts ?? [];
  if (!content || (content.rows.length === 0 && !content.heading && counts.length === 0)) {
    return {
      ...base,
      status: { heading: labels.emptyTitle, body: labels.emptyBody },
      buttons,
      footer,
    };
  }
  return {
    ...base,
    heading: content.heading ?? null,
    rows: content.rows,
    counts,
    buttons,
    footer,
  };
}

function spoken(parts: (string | null | undefined)[]): string {
  return parts.filter(Boolean).join(", ");
}

export function tileLabel(model: TileModel): string {
  return spoken([model.title, model.status?.heading, model.status?.body, model.heading, model.footer]);
}

export function rowLabel(row: TileRow): string {
  return spoken([row.title, row.detail, ...(row.badges ?? []), ...(row.assignees ?? [])]);
}

export function countsLabel(counts: readonly TileCount[]): string {
  return spoken(counts.map((count) => `${count.value} ${count.label}`));
}

export function rowsForHeight(heightDp: number): number {
  if (!Number.isFinite(heightDp) || heightDp <= 0) return 1;
  return Math.max(1, Math.min(5, Math.floor((heightDp - 64) / 32)));
}

export type TileLayout = "count" | "compact" | "row" | "list" | "grouped";

const ROW_DP = 118;
const ROW_INSET_DP = 16;

export function layoutFor(widthDp: number, heightDp: number): TileLayout {
  const { cols } = cellsForSize(widthDp, heightDp);
  const rows = Number.isFinite(heightDp) ? Math.round((heightDp + ROW_INSET_DP) / ROW_DP) : 1;
  if (cols < 3) return rows < 2 ? "count" : "compact";
  if (rows < 2) return "row";
  return rows < 3 ? "list" : "grouped";
}

export type TileItem =
  | { type: "group"; key: string; label: string }
  | { type: "row"; row: TileRow };

export interface TileView {
  layout: TileLayout;
  counts: TileCount[];
  items: TileItem[];
  rowButtons: boolean;
  badges: boolean;
  assignees: boolean;
  footer: boolean;
}

const CHROME_DP = 64;
const GROUP_DP = 20;
const COUNTS_DP = 44;

interface RowParts {
  rowButtons: boolean;
  badges: boolean;
  assignees: boolean;
}

function rowCost(row: TileRow, parts: RowParts): number {
  const text = 17 + (row.detail || (parts.badges && row.badges?.length) ? 16 : 0);
  const button = parts.rowButtons && row.button ? 28 : 0;
  const assignees = parts.assignees && row.assignees?.length ? 22 : 0;
  return 12 + Math.max(text, button, assignees);
}

function rowItems(rows: readonly TileRow[]): TileItem[] {
  return rows.map((row) => ({ type: "row", row }));
}

function fitItems(rows: readonly TileRow[], room: number, parts: RowParts, grouped: boolean): TileItem[] {
  const items: TileItem[] = [];
  let used = 0;
  let group: string | undefined;
  for (const row of rows) {
    const header = grouped && row.group !== undefined && row.group !== group;
    const cost = rowCost(row, parts) + (header ? GROUP_DP : 0);
    if (items.length > 0 && used + cost > room) break;
    if (header && row.group !== undefined) {
      items.push({ type: "group", key: `group:${row.group}`, label: row.group });
      group = row.group;
    }
    items.push({ type: "row", row });
    used += cost;
  }
  return items;
}

export function tileView(model: TileModel, widthDp: number, heightDp: number): TileView {
  if (!model.adaptive) {
    return {
      layout: "list",
      counts: [],
      items: rowItems(model.rows.slice(0, rowsForHeight(heightDp))),
      rowButtons: true,
      badges: true,
      assignees: true,
      footer: true,
    };
  }
  const layout = layoutFor(widthDp, heightDp);
  const parts: RowParts = {
    rowButtons: layout === "row" || layout === "list" || layout === "grouped",
    badges: layout !== "compact" && layout !== "count",
    assignees: layout === "grouped",
  };
  const height = Number.isFinite(heightDp) && heightDp > 0 ? heightDp : 0;
  const counts = layout === "count" || layout === "compact" ? model.counts : [];
  const room = height - CHROME_DP - (counts.length > 0 ? COUNTS_DP : 0);
  let items: TileItem[];
  if (layout === "count") items = counts.length > 0 ? [] : rowItems(model.rows.slice(0, 1));
  else if (layout === "row") items = rowItems(model.rows.slice(0, 1));
  else items = fitItems(model.rows, room, parts, layout === "grouped");
  return {
    layout,
    counts,
    items,
    ...parts,
    footer: model.status !== null || (layout !== "count" && layout !== "row"),
  };
}
