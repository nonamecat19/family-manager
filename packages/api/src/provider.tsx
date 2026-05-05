import { decodeAccessClaims, useAuth } from "@fm/auth";
import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";

import { authRecovery, scopedRecovery } from "./authRetry.ts";
import { createClients, type Clients, type ClientsOptions } from "./client.ts";
import { NoteAccess } from "./noteAccess.ts";
import type { NoteJournal } from "./noteJournal.ts";
import { scopedToken, type NoteReplica } from "./noteOffline.ts";
import { disposeNoteSyncs } from "./noteSync.ts";
import { queryCacheScope, queryClientForScope, retireQueryClient } from "./providerCache.ts";
import { applyQueryRetentionDefaults, installQueryCacheRetention, queryRetentionPolicy } from "./queryKeys.ts";
import { shouldRetryQuery } from "./retry.ts";

const ClientsContext = createContext<Clients | null>(null);

interface SessionScopeContextValue {
  sessionGeneration: number;
  familyId: string;
  memberId: string;
}

const SessionScopeContext = createContext<SessionScopeContextValue | null>(null);

export interface ApiProviderProps extends ClientsOptions {
  queryClient?: QueryClient;
  sessionGeneration: number;
  familyId: string;
  memberId: string;
  noteJournal?: NoteJournal;
  noteReplica?: NoteReplica;
  children: ReactNode;
}

export type { Clients, ClientsOptions };

export interface NoteHost {
  scope: string;
  userId: string;
  familyId: string;
  client: QueryClient | null;
  notes: Clients["notes"];
  tasks: Clients["tasks"];
  access: NoteAccess;
  journal?: NoteJournal;
  replica?: NoteReplica;
}

const NoteHostContext = createContext<NoteHost | null>(null);

export function useNoteHost(): NoteHost {
  const ctx = useContext(NoteHostContext);
  if (!ctx) throw new Error("useNoteHost: no <ApiProvider> above this component");
  return ctx;
}

export function createQueryClient(): QueryClient {
  const queryCache = new QueryCache();
  installQueryCacheRetention(queryCache);
  const client = new QueryClient({
    queryCache,
    defaultOptions: {
      queries: {
        staleTime: (query) => queryRetentionPolicy(query.queryKey).staleTime,
        gcTime: 5 * 60_000,
        retry: shouldRetryQuery,
        refetchOnWindowFocus: false,
      },
      mutations: { retry: 0 },
    },
  });
  applyQueryRetentionDefaults(client);
  return client;
}

export function ApiProvider({
  baseUrl,
  serviceUrls,
  getAccessToken,
  queryClient,
  sessionGeneration,
  familyId,
  memberId,
  noteJournal,
  noteReplica,
  children,
}: ApiProviderProps) {
  const { refreshAccessToken } = useAuth();
  const recovery = useMemo(() => authRecovery(refreshAccessToken), [refreshAccessToken]);
  const clients = useMemo(
    () => createClients({ baseUrl, serviceUrls, getAccessToken, authRecovery: recovery }),
    [baseUrl, serviceUrls, getAccessToken, recovery],
  );
  const cacheScope = queryCacheScope(sessionGeneration, familyId, memberId);
  const initialCacheScope = useRef(cacheScope);
  const qc = useMemo(
    () => queryClientForScope(cacheScope, initialCacheScope.current, queryClient, createQueryClient),
    [queryClient, cacheScope],
  );
  const previousClient = useRef<QueryClient | null>(null);
  const noteScope = JSON.stringify([memberId ?? "", familyId ?? ""]);
  const noteHost = useMemo<NoteHost>(() => {
    const access = new NoteAccess();
    const scope = { userId: memberId ?? "", familyId: familyId ?? "" };
    const token = scopedToken(getAccessToken, decodeAccessClaims, scope, () => access.closed);
    const scopedAuthRecovery = scopedRecovery(recovery, decodeAccessClaims, scope, () => access.closed);
    const { notes, tasks } = createClients({ baseUrl, serviceUrls, getAccessToken: token, authRecovery: scopedAuthRecovery });
    return {
      ...scope,
      scope: noteScope,
      client: null,
      notes,
      tasks,
      access,
    };
  }, [noteScope, memberId, familyId, baseUrl, serviceUrls, getAccessToken, recovery]);
  noteHost.journal = noteJournal;
  noteHost.replica = noteReplica;

  useEffect(() => {
    retireQueryClient(previousClient.current, qc);
    previousClient.current = qc;
  }, [qc]);

  useEffect(() => {
    noteHost.client = qc;
  }, [noteHost, qc]);

  useEffect(() => () => disposeNoteSyncs(noteHost), [noteHost]);

  const sessionScope = useMemo<SessionScopeContextValue>(
    () => ({ sessionGeneration, familyId, memberId }),
    [sessionGeneration, familyId, memberId],
  );

  return (
    <QueryClientProvider client={qc}>
      <ClientsContext.Provider value={clients}>
        <SessionScopeContext.Provider value={sessionScope}>
          <NoteHostContext.Provider value={noteHost}>{children}</NoteHostContext.Provider>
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
