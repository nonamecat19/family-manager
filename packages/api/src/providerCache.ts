import type { QueryClient } from "@tanstack/react-query";

export function queryCacheScope(sessionGeneration: number, familyId: string, memberId: string) {
  return JSON.stringify([sessionGeneration, familyId, memberId]);
}

export function queryClientForScope(
  cacheScope: string,
  initialCacheScope: string,
  queryClient: QueryClient | undefined,
  createQueryClient: () => QueryClient,
) {
  return cacheScope === initialCacheScope && queryClient ? queryClient : createQueryClient();
}

export function retireQueryClient(previous: QueryClient | null, next: QueryClient) {
  if (previous && previous !== next) {
    void previous.cancelQueries();
    previous.clear();
  }
}
