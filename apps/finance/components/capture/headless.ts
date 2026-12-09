import { createClients } from "@fm/api";
import { isRefreshRejection } from "@fm/api";
import { decodeAccessClaims, getInstallId, secureTokenStore, SessionManager, tokensFromResponse } from "@fm/auth";
import Constants from "expo-constants";

import { drainNotificationQueue, acknowledgeNotifications } from "../../modules/notification-listener/index.ts";
import { flushNativeCaptureQueue } from "./uploader.ts";

const extra = Constants.expoConfig?.extra as
  | { apiBaseUrl?: string; serviceUrls?: Record<string, string> }
  | undefined;
const baseUrl = extra?.apiBaseUrl ?? "http://localhost:8083";
const serviceUrls = extra?.serviceUrls;

export async function runHeadlessCaptureUpload(): Promise<void> {
  try {
    const unauthenticatedClients = createClients({
      baseUrl,
      serviceUrls,
      getAccessToken: async () => null,
    });
    const session = new SessionManager(
      secureTokenStore,
      async (refreshToken) =>
        tokensFromResponse(await unauthenticatedClients.auth.refresh({ refreshToken }), Date.now()),
      Date.now,
      isRefreshRejection,
    );
    const getAccessToken = async () => (await session.ensureFresh())?.accessToken ?? null;
    const token = await getAccessToken();
    const ownerId = decodeAccessClaims(token)?.userId;
    if (!token || !ownerId) return;

    await flushNativeCaptureQueue({
      nativeQueue: { drainNotificationQueue, acknowledgeNotifications },
      ownerId,
      deviceId: await getInstallId(),
      getAccessToken,
      createCaptureClient: (accessToken) =>
        createClients({
          baseUrl,
          serviceUrls,
          getAccessToken: async () => accessToken,
        }).capture,
    });
  } catch {
    return;
  }
}
