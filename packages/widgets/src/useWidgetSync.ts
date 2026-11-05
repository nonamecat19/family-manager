import { useClients } from "@fm/api";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { Platform } from "react-native";

import type { WidgetController } from "./controller.ts";
import {
  registerWidgetRefreshTask,
  unregisterWidgetRefreshTask,
  useRefreshWidgetsOnMutation,
} from "./refresh.ts";

export type WidgetSessionStatus = "loading" | "authenticated" | "anonymous";

function ignore(): void {}

export function useWidgetSync(
  controller: WidgetController,
  status: WidgetSessionStatus,
  identity: string,
): void {
  const clients = useClients();
  const queryClient = useQueryClient();
  const supported = Platform.OS === "android" || Platform.OS === "ios";

  const refresh = useCallback(async () => {
    if (!supported || status !== "authenticated") return;
    await controller.refreshAll(async () => clients);
  }, [supported, status, controller, clients]);

  useEffect(() => {
    if (!supported) return;
    if (status === "anonymous") {
      void controller.signOut().catch(ignore);
      void unregisterWidgetRefreshTask().catch(ignore);
      return;
    }
    if (status !== "authenticated") return;
    controller.invalidate();
    void registerWidgetRefreshTask().catch(ignore);
    void refresh().catch(ignore);
  }, [supported, status, identity, controller, refresh]);

  useRefreshWidgetsOnMutation(queryClient, refresh);
}
