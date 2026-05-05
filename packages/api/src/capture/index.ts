import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  SuggestionStatus,
  type Suggestion,
  type Money as CaptureMoneyType,
} from "@fm/sdk/capture/v1/capture_pb";
import type { Clients } from "../client.ts";
import { useClients, useSessionScope } from "../provider.tsx";
import { signedIn } from "../sessionQuery.ts";
import { queryKeys } from "../queryKeys.ts";
import "../services/capture.ts";
import "../services/finance.ts";
import {
  confirmSuggestionWithFinance,
  type SuggestionConfirmationStore,
} from "../captureConfirmation.ts";

export { Direction } from "../captureConfirmation.ts";
export type { PendingSuggestionConfirmation, SuggestionConfirmationStore, SuggestionCreateRequest } from "../captureConfirmation.ts";
export * from "../captureUtils.ts";
export * from "../captureQueue.ts";
export * from "../captureBanks.ts";

export function useSuggestions(
  status: SuggestionStatus = SuggestionStatus.PENDING,
  options: { enabled?: boolean; pageSize?: number } = {},
) {
  const { capture } = useClients();
  return useInfiniteQuery({
    queryKey: queryKeys.captureSuggestions(status),
    queryFn: ({ pageParam }) =>
      capture.listSuggestions({ status, pageSize: options.pageSize ?? 20, cursor: pageParam }),
    initialPageParam: "",
    getNextPageParam: (last) => (last.nextCursor === "" ? undefined : last.nextCursor),
    enabled: options.enabled ?? true,
    select: (data) => ({
      pages: data.pages.map((page) => page.suggestions),
      pageParams: data.pageParams,
    }),
  });
}

export function usePendingSuggestionsCount() {
  const { capture } = useClients();
  const { memberId } = useSessionScope();
  return useQuery({
    enabled: signedIn(memberId),
    queryKey: queryKeys.capturePendingCount(),
    queryFn: async () => {
      const response = await capture.listSuggestions({ status: SuggestionStatus.PENDING, pageSize: 1 });
      return response.pendingCount;
    },
    staleTime: 30_000,
  });
}

export function useConfirmSuggestion(store: SuggestionConfirmationStore) {
  const clients = useClients();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { suggestion: Suggestion; accountId: string; categoryId: string }) =>
      confirmSuggestionWithFinance(clients, store, input),
    onSuccess: () => {
      invalidateCapture(qc);
      invalidateFinanceReadModels(qc);
    },
  });
}

function invalidateCapture(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: queryKeys.capture });
}

function invalidateFinanceReadModels(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: queryKeys.financeTransactions });
  void qc.invalidateQueries({ queryKey: queryKeys.financeAnalytics });
  void qc.invalidateQueries({ queryKey: queryKeys.financeOverviewRoot });
}

export function useDismissSuggestion() {
  const { capture } = useClients();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (suggestionId: string) => {
      const response = await capture.dismissSuggestion({ suggestionId });
      return response.suggestion;
    },
    onSuccess: () => invalidateCapture(qc),
  });
}

export function useCaptureSettings() {
  const { capture } = useClients();
  return useQuery({
    queryKey: queryKeys.captureSettings(),
    queryFn: async () => (await capture.getCaptureSettings({})).settings ?? null,
  });
}

export function useUpdateCaptureSettings() {
  const { capture } = useClients();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { enabled: boolean; allowedPackages: string[] }) =>
      (await capture.setCaptureSettings(input)).settings ?? null,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.captureSettings() });
    },
  });
}

export function useDeleteCapturedNotification() {
  const { capture } = useClients();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (notificationId: string) => {
      await capture.deleteCapturedNotification({ notificationId });
    },
    onSuccess: () => invalidateCapture(qc),
  });
}

export function useCapturedNotifications(options: { enabled?: boolean; pageSize?: number } = {}) {
  const { capture } = useClients();
  return useInfiniteQuery({
    queryKey: queryKeys.captureNotifications(),
    queryFn: ({ pageParam }) =>
      capture.listCapturedNotifications({ pageSize: options.pageSize ?? 50, cursor: pageParam }),
    initialPageParam: "",
    getNextPageParam: (last) => (last.nextCursor === "" ? undefined : last.nextCursor),
    enabled: options.enabled ?? true,
    select: (data) => ({
      pages: data.pages.map((page) => page.notifications),
      pageParams: data.pageParams,
    }),
  });
}

export function usePrefillRules(options: { enabled?: boolean } = {}) {
  const { capture } = useClients();
  return useQuery({
    queryKey: [...queryKeys.capture, "prefill", "rules"],
    queryFn: async () => (await capture.listPrefillRules({})).rules,
    enabled: options.enabled ?? true,
  });
}

export function useDeletePrefillRule() {
  const { capture } = useClients();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<Clients["capture"]["deletePrefillRule"]>[0]) =>
      capture.deletePrefillRule(input),
    onSuccess: () => invalidateCapture(qc),
  });
}

export function useClearPrefillRules() {
  const { capture } = useClients();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => capture.clearPrefillRules({}),
    onSuccess: () => invalidateCapture(qc),
  });
}

export { SuggestionStatus };
export type { Suggestion, CaptureMoneyType as CaptureMoney };
