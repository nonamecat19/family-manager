import {
  createClients,
  isRefreshRejection,
  type Clients,
  type ClientsOptions,
} from "@fm/api";
import {
  SessionManager,
  secureTokenStore,
  tokensFromResponse,
  type Tokens,
} from "@fm/auth";

import type { ClientsProvider } from "./actions.ts";

export interface WidgetSessionOptions {
  baseUrl: string;
  serviceUrls?: ClientsOptions["serviceUrls"];
}

export function createWidgetClientsProvider(
  options: WidgetSessionOptions,
): ClientsProvider {
  const anonymous = createClients({
    baseUrl: options.baseUrl,
    serviceUrls: options.serviceUrls,
    getAccessToken: async () => null,
  });

  async function refresh(refreshToken: string): Promise<Tokens> {
    const res = await anonymous.auth.refresh({ refreshToken });
    return tokensFromResponse(res, Date.now());
  }

  return async (): Promise<Clients | null> => {
    const manager = new SessionManager(
      secureTokenStore,
      refresh,
      Date.now,
      isRefreshRejection,
    );
    const tokens = await manager.ensureFresh();
    if (!tokens) {
      if (await secureTokenStore.read()) throw new Error("the widget session could not be refreshed");
      return null;
    }
    return createClients({
      baseUrl: options.baseUrl,
      serviceUrls: options.serviceUrls,
      getAccessToken: async () => {
        const fresh = await manager.ensureFresh();
        return fresh?.accessToken ?? null;
      },
    });
  };
}
