import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { decodeAccessClaims, type AccessClaims } from "./claims.ts";
import {
  SessionManager,
  type BeforeEndHook,
  type SessionStatus,
  type TokenStore,
  type Tokens,
} from "./session.ts";

export interface AuthContextValue {
  status: SessionStatus;
  getAccessToken(): Promise<string | null>;
  signIn(tokens: Tokens): Promise<void>;
  signOut(): Promise<void>;
  claims: AccessClaims | null;
  refreshNow(): Promise<void>;
  refreshAccessToken(rejected: string): Promise<string | null>;
  registerBeforeSignOut(hook: BeforeEndHook): () => void;
  sessionGeneration: number;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderProps {
  store: TokenStore;
  refresh: (refreshToken: string) => Promise<Tokens>;
  revoke?: (refreshToken: string) => Promise<void>;
  isRefreshRejection?: (error: unknown) => boolean;
  children: ReactNode;
}

export function AuthProvider({
  store,
  refresh,
  revoke,
  isRefreshRejection,
  children,
}: AuthProviderProps) {
  const manager = useMemo(
    () => new SessionManager(store, refresh, Date.now, isRefreshRejection),
    [store, refresh, isRefreshRejection],
  );
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [claims, setClaims] = useState<AccessClaims | null>(null);
  const [sessionGeneration, setSessionGeneration] = useState(0);

  const sync = useCallback(() => {
    setStatus(manager.status());
    setClaims(decodeAccessClaims(manager.current()?.accessToken));
    setSessionGeneration(manager.currentGeneration());
  }, [manager]);

  useEffect(() => {
    let cancelled = false;
    void manager.load().then(() => {
      if (!cancelled) sync();
    });
    return () => {
      cancelled = true;
    };
  }, [manager, sync]);

  const getAccessToken = useCallback(async () => {
    const tokens = await manager.ensureFresh();
    sync();
    return tokens?.accessToken ?? null;
  }, [manager, sync]);

  const signIn = useCallback(
    async (tokens: Tokens) => {
      await manager.set(tokens);
      sync();
    },
    [manager, sync],
  );

  const signOut = useCallback(async () => {
    await manager.end(revoke);
    sync();
  }, [manager, revoke, sync]);

  const refreshNow = useCallback(async () => {
    await manager.forceRefresh();
    sync();
  }, [manager, sync]);

  const refreshAccessToken = useCallback(
    async (rejected: string) => {
      await manager.load();
      const current = manager.current();
      const tokens = current && current.accessToken !== rejected ? current : await manager.forceRefresh();
      sync();
      return tokens?.accessToken ?? null;
    },
    [manager, sync],
  );

  const registerBeforeSignOut = useCallback(
    (hook: BeforeEndHook) => manager.onBeforeEnd(hook),
    [manager],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      claims,
      getAccessToken,
      signIn,
      signOut,
      refreshNow,
      refreshAccessToken,
      registerBeforeSignOut,
      sessionGeneration,
    }),
    [status, claims, getAccessToken, signIn, signOut, refreshNow, refreshAccessToken, registerBeforeSignOut, sessionGeneration],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth: no <AuthProvider> above this component");
  return ctx;
}
