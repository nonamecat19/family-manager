import type { Clients } from "@fm/api";

import {
  errorSnapshot,
  okSnapshot,
  signedOutSnapshot,
  type SnapshotJson,
  type WidgetSnapshot,
} from "./snapshot.ts";

export type WidgetOutcome = "ok" | "error" | "signedOut";

export type ClientsProvider = () => Promise<Clients | null>;

export interface WidgetRunOptions {
  widgetId: string;
  getClients: ClientsProvider;
  build: (clients: Clients) => Promise<SnapshotJson>;
  publish: (snapshot: WidgetSnapshot) => Promise<void> | void;
  now?: () => Date;
}

export interface WidgetActionOptions extends WidgetRunOptions {
  perform: (clients: Clients) => Promise<unknown>;
}

const UNAUTHENTICATED = 16;

export function isUnauthenticated(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  return (error as { code?: unknown }).code === UNAUTHENTICATED;
}

async function safePublish(
  options: WidgetRunOptions,
  snapshot: WidgetSnapshot,
): Promise<void> {
  try {
    await options.publish(snapshot);
  } catch {
    return;
  }
}

async function acquireClients(
  options: WidgetRunOptions,
): Promise<Clients | WidgetOutcome> {
  const now = options.now?.() ?? new Date();
  let clients: Clients | null;
  try {
    clients = await options.getClients();
  } catch {
    await safePublish(options, errorSnapshot(options.widgetId, now));
    return "error";
  }
  if (!clients) {
    await safePublish(options, signedOutSnapshot(options.widgetId, now));
    return "signedOut";
  }
  return clients;
}

export async function refreshWidget(
  options: WidgetRunOptions,
): Promise<WidgetOutcome> {
  const acquired = await acquireClients(options);
  if (typeof acquired === "string") return acquired;
  const now = options.now?.() ?? new Date();
  try {
    const data = await options.build(acquired);
    await safePublish(options, okSnapshot(options.widgetId, data, now));
    return "ok";
  } catch (error) {
    if (isUnauthenticated(error)) {
      await safePublish(options, signedOutSnapshot(options.widgetId, now));
      return "signedOut";
    }
    await safePublish(options, errorSnapshot(options.widgetId, now));
    return "error";
  }
}

export async function runWidgetAction(
  options: WidgetActionOptions,
): Promise<WidgetOutcome> {
  const acquired = await acquireClients(options);
  if (typeof acquired === "string") return acquired;
  const now = options.now?.() ?? new Date();
  try {
    await options.perform(acquired);
  } catch (error) {
    if (isUnauthenticated(error)) {
      await safePublish(options, signedOutSnapshot(options.widgetId, now));
      return "signedOut";
    }
    await safePublish(options, errorSnapshot(options.widgetId, now));
    return "error";
  }
  try {
    const data = await options.build(acquired);
    await safePublish(options, okSnapshot(options.widgetId, data, now));
  } catch {
    return "ok";
  }
  return "ok";
}
