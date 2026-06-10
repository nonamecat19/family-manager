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
}

export interface TileContent {
  heading?: string;
  rows: TileRow[];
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
  buttons: TileButton[];
  footer: string | null;
}

export interface TileOptions {
  title: string;
  uri: string;
  snapshot: WidgetSnapshot | null;
  labels: TileLabels;
  content: (data: SnapshotJson) => TileContent | null;
  buttons?: TileButton[];
  formatTime?: (date: Date) => string;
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
    buttons: [],
    footer: null,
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
  if (!content || (content.rows.length === 0 && !content.heading)) {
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
  return spoken([row.title, row.detail]);
}

export function rowsForHeight(heightDp: number): number {
  if (!Number.isFinite(heightDp) || heightDp <= 0) return 1;
  return Math.max(1, Math.min(5, Math.floor((heightDp - 64) / 32)));
}
