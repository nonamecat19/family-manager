import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";

import { createClients, type Clients, type ClientsOptions } from "./client.ts";
import { shouldRetryQuery } from "./retry.ts";

const ClientsContext = createContext<Clients | null>(null);

interface SessionScopeContextValue {
  sessionGeneration: number;
  familyId: string;
}

const SessionScopeContext = createContext<SessionScopeContextValue | null>(null);

export interface ApiProviderProps extends ClientsOptions {
  queryClient?: QueryClient;
  sessionGeneration: number;
  familyId: string;
  children: ReactNode;
}

export type { Clients, ClientsOptions };

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 24 * 60 * 60_000,
        retry: shouldRetryQuery,
        refetchOnWindowFocus: false,
      },
      mutations: { retry: 0 },
    },
  });
}

export function ApiProvider({
  baseUrl,
  serviceUrls,
  getAccessToken,
  queryClient,
  sessionGeneration,
  familyId,
  children,
}: ApiProviderProps) {
  const clients = useMemo(
    () => createClients({ baseUrl, serviceUrls, getAccessToken }),
    [baseUrl, serviceUrls, getAccessToken],
  );
  const cacheScope = JSON.stringify([sessionGeneration, familyId]);
  const initialCacheScope = useRef(cacheScope);
  const qc = useMemo(
    () => cacheScope === initialCacheScope.current && queryClient ? queryClient : createQueryClient(),
    [queryClient, cacheScope],
  );
  const previousClient = useRef<QueryClient | null>(null);

  useEffect(() => {
    const previous = previousClient.current;
    if (previous && previous !== qc) {
      void previous.cancelQueries();
      previous.clear();
    }
    previousClient.current = qc;
  }, [qc]);

  const sessionScope = useMemo<SessionScopeContextValue>(
    () => ({ sessionGeneration, familyId }),
    [sessionGeneration, familyId],
  );

  return (
    <QueryClientProvider client={qc}>
      <ClientsContext.Provider value={clients}>
        <SessionScopeContext.Provider value={sessionScope}>
          {children}
        </SessionScopeContext.Provider>
      </ClientsContext.Provider>
    </QueryClientProvider>
  );
}

export function useClients(): Clients {
  const ctx = useContext(ClientsContext);
  if (!ctx) throw new Error("useClients: no <ApiProvider> above this component");
  return ctx;
}

export function useSessionScope(): SessionScopeContextValue {
  const ctx = useContext(SessionScopeContext);
  if (!ctx) throw new Error("useSessionScope: no <ApiProvider> above this component");
  return ctx;
}
