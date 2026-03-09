import type { QueryClient } from "@tanstack/react-query";
import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import { useEffect } from "react";

import {
  MIN_REFRESH_INTERVAL_MINUTES,
  subscribeRefreshOnMutation,
} from "./mutationRefresh.ts";

export const WIDGET_REFRESH_TASK = "fm-widget-refresh";

export type WidgetRefresh = () => Promise<void>;

export function defineWidgetRefreshTask(refresh: WidgetRefresh): void {
  if (TaskManager.isTaskDefined(WIDGET_REFRESH_TASK)) return;
  TaskManager.defineTask(WIDGET_REFRESH_TASK, async () => {
    try {
      await refresh();
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

export async function registerWidgetRefreshTask(): Promise<boolean> {
  const status = await BackgroundTask.getStatusAsync();
  if (status !== BackgroundTask.BackgroundTaskStatus.Available) return false;
  if (await TaskManager.isTaskRegisteredAsync(WIDGET_REFRESH_TASK)) return true;
  await BackgroundTask.registerTaskAsync(WIDGET_REFRESH_TASK, {
    minimumInterval: MIN_REFRESH_INTERVAL_MINUTES,
  });
  return true;
}

export async function unregisterWidgetRefreshTask(): Promise<void> {
  if (await TaskManager.isTaskRegisteredAsync(WIDGET_REFRESH_TASK)) {
    await BackgroundTask.unregisterTaskAsync(WIDGET_REFRESH_TASK);
  }
}

export function useRefreshWidgetsOnMutation(
  queryClient: QueryClient,
  refresh: WidgetRefresh,
): void {
  useEffect(
    () => subscribeRefreshOnMutation(queryClient.getMutationCache(), refresh),
    [queryClient, refresh],
  );
}

export function useWidgetBackgroundRefresh(): void {
  useEffect(() => {
    void registerWidgetRefreshTask().catch(() => false);
  }, []);
}
