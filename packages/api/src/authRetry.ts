import { Code, ConnectError, type Interceptor } from "@connectrpc/connect";

export type RefreshAccessToken = (rejected: string) => Promise<string | null>;

export interface AuthRecovery {
  refreshFor(rejected: string): Promise<string | null>;
  refusedAfterRefresh(token: string): void;
}

const REMEMBERED = 32;

function trim<T>(entries: Map<string, T> | Set<string>) {
  if (entries.size <= REMEMBERED) return;
  const oldest = entries.keys().next();
  if (!oldest.done) entries.delete(oldest.value);
}

export function authRecovery(refresh: RefreshAccessToken): AuthRecovery {
  const attempts = new Map<string, Promise<string | null>>();
  const refused = new Set<string>();
  return {
    refreshFor(rejected) {
      if (refused.has(rejected)) return Promise.resolve(null);
      let attempt = attempts.get(rejected);
      if (!attempt) {
        attempt = refresh(rejected).catch(() => null);
        attempts.set(rejected, attempt);
        trim(attempts);
      }
      return attempt;
    },
    refusedAfterRefresh(token) {
      refused.add(token);
      trim(refused);
    },
  };
}

export function scopedRecovery(
  recovery: AuthRecovery,
  claimsOf: (token: string) => { userId: string; familyId: string } | null,
  scope: { userId: string; familyId: string },
  closed: () => boolean = () => false,
): AuthRecovery {
  return {
    async refreshFor(rejected) {
      const token = await recovery.refreshFor(rejected);
      const claims = token ? claimsOf(token) : null;
      if (closed() || !token || !claims || claims.userId !== scope.userId || claims.familyId !== scope.familyId) {
        return null;
      }
      return token;
    },
    refusedAfterRefresh(token) {
      recovery.refusedAfterRefresh(token);
    },
  };
}

function isUnauthenticated(error: unknown): boolean {
  return ConnectError.from(error).code === Code.Unauthenticated;
}

export function authInterceptor(
  isPublic: (service: string, method: string) => boolean,
  getAccessToken: () => Promise<string | null>,
  recovery?: AuthRecovery,
): Interceptor {
  return (next) => async (req) => {
    if (isPublic(req.service.typeName, req.method.name)) return next(req);
    const token = await getAccessToken();
    if (token) req.header.set("Authorization", `Bearer ${token}`);
    try {
      return await next(req);
    } catch (error) {
      if (!recovery || !token || req.stream || !isUnauthenticated(error)) throw error;
      const fresh = await recovery.refreshFor(token);
      if (!fresh || fresh === token) throw error;
      req.header.set("Authorization", `Bearer ${fresh}`);
      try {
        return await next(req);
      } catch (retryError) {
        if (isUnauthenticated(retryError)) recovery.refusedAfterRefresh(fresh);
        throw retryError;
      }
    }
  };
}
