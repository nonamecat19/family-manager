import { createClient } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import { tokensFromResponse, type SessionStatus, type Tokens } from "@fm/auth";
import { AuthService } from "@fm/sdk/auth/v1/auth_pb";

export interface SessionRefresherOptions {
  authUrl: string;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
}

export interface SessionRefresher {
  refresh(refreshToken: string): Promise<Tokens>;
  revoke(refreshToken: string): Promise<void>;
}

export function createSessionRefresher({ authUrl, fetch, now = () => Date.now() }: SessionRefresherOptions): SessionRefresher {
  const client = createClient(
    AuthService,
    createConnectTransport({
      baseUrl: authUrl,
      useBinaryFormat: false,
      fetch,
    }),
  );

  return {
    async refresh(refreshToken) {
      const res = await client.refresh({ refreshToken });
      return tokensFromResponse(res, now());
    },
    async revoke(refreshToken) {
      await client.logout({ refreshToken });
    },
  };
}

export const SIGN_IN_ROUTE = "/(auth)/login";
export const SIGNED_IN_ROUTE = "/(app)";
export const AUTH_GROUP = "(auth)";

export type SessionRedirect = typeof SIGN_IN_ROUTE | typeof SIGNED_IN_ROUTE | null;

export function sessionRedirect(status: SessionStatus, firstSegment: string | undefined): SessionRedirect {
  if (status === "loading") return null;
  const inAuthGroup = firstSegment === AUTH_GROUP;
  if (status === "anonymous" && !inAuthGroup) return SIGN_IN_ROUTE;
  if (status === "authenticated" && inAuthGroup) return SIGNED_IN_ROUTE;
  return null;
}
