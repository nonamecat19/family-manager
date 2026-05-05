import type { QueryKey } from "@tanstack/react-query";

export function signedIn(memberId: string): boolean {
  return memberId !== "";
}

export function sessionQuery<T, K extends QueryKey>(queryKey: K, queryFn: () => Promise<T>, memberId: string) {
  return { queryKey, queryFn, enabled: signedIn(memberId) };
}
