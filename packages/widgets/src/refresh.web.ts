import type { QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { subscribeRefreshOnMutation } from "./mutationRefresh.ts";

export const WIDGET_REFRESH_TASK = "fm-widget-refresh";

export type WidgetRefresh = () => Promise<void>;

export function defineWidgetRefreshTask(_refresh: WidgetRefresh): void {}

export async function registerWidgetRefreshTask(): Promise<boolean> {
  return false;
}

export async function unregisterWidgetRefreshTask(): Promise<void> {}

export function useRefreshWidgetsOnMutation(
  queryClient: QueryClient,
  refresh: WidgetRefresh,
): void {
  useEffect(
    () => subscribeRefreshOnMutation(queryClient.getMutationCache(), refresh),
    [queryClient, refresh],
  );
}

export function useWidgetBackgroundRefresh(): void {}
