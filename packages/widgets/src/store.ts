import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";

import {
  parseSnapshot,
  serializeSnapshot,
  type WidgetSnapshot,
} from "./snapshot.ts";

interface FmWidgetStoreNative {
  read(key: string): string | null;
  write(key: string, value: string): void;
  remove(key: string): void;
  removeByPrefix(prefix: string): void;
  reload(): void;
}

export const SNAPSHOT_KEY_PREFIX = "fm.widget.snapshot.";

export type AndroidRefresh = (widgetId: string) => Promise<void> | void;

let androidRefresh: AndroidRefresh | null = null;

function nativeStore(): FmWidgetStoreNative | null {
  return requireOptionalNativeModule<FmWidgetStoreNative>("FmWidgetStore");
}

export function snapshotKey(widgetId: string): string {
  return `${SNAPSHOT_KEY_PREFIX}${widgetId}`;
}

export function setAndroidRefresh(refresh: AndroidRefresh | null): void {
  androidRefresh = refresh;
}

export function readStoreValue(key: string): string | null {
  return nativeStore()?.read(key) ?? null;
}

export function writeStoreValue(key: string, value: string): void {
  nativeStore()?.write(key, value);
}

export function removeStoreValue(key: string): void {
  nativeStore()?.remove(key);
}

export function removeStoreValuesByPrefix(prefix: string): void {
  nativeStore()?.removeByPrefix(prefix);
}

export function readSnapshot(widgetId: string): WidgetSnapshot | null {
  return parseSnapshot(readStoreValue(snapshotKey(widgetId)));
}

export async function publishSnapshot(
  snapshot: WidgetSnapshot,
): Promise<void> {
  const store = nativeStore();
  if (!store) return;
  store.write(snapshotKey(snapshot.widgetId), serializeSnapshot(snapshot));
  if (Platform.OS === "android") {
    await androidRefresh?.(snapshot.widgetId);
    return;
  }
  store.reload();
}

export async function redrawWidgets(widgetIds: readonly string[]): Promise<void> {
  const store = nativeStore();
  if (!store) return;
  if (Platform.OS === "android") {
    for (const widgetId of widgetIds) await androidRefresh?.(widgetId);
    return;
  }
  store.reload();
}

export function clearSnapshots(): void {
  nativeStore()?.removeByPrefix(SNAPSHOT_KEY_PREFIX);
  nativeStore()?.reload();
}
