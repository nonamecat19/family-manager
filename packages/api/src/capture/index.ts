import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  Direction,
  SuggestionStatus,
  type Suggestion,
  type Money,
  SubmitRejectReason,
  SubmitResult,
} from "@fm/sdk/capture/v1/capture_pb";
import { useClients } from "../provider.tsx";
import { queryKeys } from "../queryKeys.ts";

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
  return useQuery({
    queryKey: queryKeys.capturePendingCount(),
    queryFn: async () => {
      const response = await capture.listSuggestions({ status: SuggestionStatus.PENDING, pageSize: 1 });
      return response.pendingCount;
    },
    staleTime: 30_000,
  });
}

export function useConfirmSuggestion() {
  const { capture } = useClients();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      suggestionId: string;
      accountId: string;
      categoryId: string;
      financeTransactionId?: string;
    }) => {
      const response = await capture.confirmSuggestion({
        suggestionId: input.suggestionId,
        accountId: input.accountId,
        categoryId: input.categoryId,
        financeTransactionId: input.financeTransactionId ?? "",
      });
      return response.suggestion;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.captureSuggestions(SuggestionStatus.PENDING) });
      qc.invalidateQueries({ queryKey: queryKeys.capturePendingCount() });
      qc.invalidateQueries({ queryKey: queryKeys.finance });
    },
  });
}

export function useDismissSuggestion() {
  const { capture } = useClients();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (suggestionId: string) => {
      const response = await capture.dismissSuggestion({ suggestionId });
      return response.suggestion;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.captureSuggestions(SuggestionStatus.PENDING) });
      qc.invalidateQueries({ queryKey: queryKeys.capturePendingCount() });
    },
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
      qc.invalidateQueries({ queryKey: queryKeys.captureSettings() });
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
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.captureNotifications() });
    },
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

export { Direction, SubmitRejectReason, SubmitResult };
export type { Suggestion, SuggestionStatus, Money };