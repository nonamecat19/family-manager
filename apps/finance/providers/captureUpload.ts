import { createClients } from "@fm/api";
import { getInstallId, useAuth } from "@fm/auth";
import { AppState } from "react-native";
import { useCallback, useEffect, useRef } from "react";

import { flushNativeCaptureQueue } from "../components/capture/uploader.ts";

export function useCaptureUploadOnForeground(baseUrl: string, serviceUrls: Record<string, string> | undefined) {
  const { claims, getAccessToken } = useAuth();
  const inFlight = useRef<Promise<void> | null>(null);
  const flush = useCallback(async () => {
    if (inFlight.current) return inFlight.current;
    const ownerId = claims?.userId;
    if (!ownerId) return;
    const work = (async () => {
      try {
        await flushNativeCaptureQueue({
          nativeQueue: await import("../modules/notification-listener/index.ts"),
          ownerId,
          deviceId: await getInstallId(),
          getAccessToken,
          createCaptureClient: (token) =>
            createClients({
              baseUrl,
              serviceUrls,
              getAccessToken: async () => token,
            }).capture,
          scheduleRetry: (delay) => {
            setTimeout(() => void flush(), delay);
          },
        });
      } catch {
        return;
      }
    })();
    inFlight.current = work;
    try {
      await work;
    } finally {
      inFlight.current = null;
    }
  }, [claims?.userId, getAccessToken, baseUrl, serviceUrls]);

  useEffect(() => {
    if (AppState.currentState === "active") void flush();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void flush();
    });
    return () => subscription.remove();
  }, [flush]);
}
