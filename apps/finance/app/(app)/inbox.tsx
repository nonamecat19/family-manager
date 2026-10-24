import { useAccounts, useCategoryTree, useTransactions } from "@fm/api/finance";
import {
  SuggestionStatus,
  useConfirmSuggestion,
  useDismissSuggestion,
  usePendingSuggestionsCount,
  useSuggestions,
  type Suggestion,
} from "@fm/api/capture";
import { useMemo, useState } from "react";
import { Alert, FlatList, RefreshControl, Text, View } from "react-native";

import { useI18n } from "@/components/i18n";
import { ConfirmSheet } from "@/components/capture/ConfirmSheet";
import { SuggestionRow } from "@/components/capture/SuggestionRow";
import { Button, EmptyState, Screen, ScreenHeader } from "@fm/ui";
import { suggestionConfirmationStore } from "../../components/capture/confirmationStore.ts";

export default function CaptureInboxScreen() {
  const { t, locale } = useI18n();
  const [selectedSuggestion, setSelectedSuggestion] = useState<Suggestion | null>(null);
  const suggestions = useSuggestions(SuggestionStatus.PENDING);
  const pendingCount = usePendingSuggestionsCount();
  const accounts = useAccounts();
  const categoryTree = useCategoryTree();
  const groups = categoryTree.data ?? [];
  const transactions = useTransactions({ pageSize: 50 });
  const confirm = useConfirmSuggestion(suggestionConfirmationStore);
  const dismiss = useDismissSuggestion();
  const rows = useMemo(() => suggestions.data?.pages.flat() ?? [], [suggestions.data?.pages]);
  const sharedAccounts = accounts.data?.shared ?? [];
  const privateAccounts = accounts.data?.privateOwn ?? [];
  const transactionRows = transactions.data?.days.flatMap((day) => day.transactions) ?? [];

  const refresh = async () => {
    await Promise.all([suggestions.refetch(), pendingCount.refetch(), accounts.refetch(), transactions.refetch()]);
  };

  const isDuplicate = (suggestion: Suggestion) => {
    if (!suggestion.amount || !suggestion.occurredAt) return false;
    const occurredAt = new Date(Number(suggestion.occurredAt.seconds) * 1000);
    const suggestionDay = Date.UTC(
      occurredAt.getFullYear(),
      occurredAt.getMonth(),
      occurredAt.getDate(),
    );
    const merchant = suggestion.merchant.trim().toLocaleLowerCase(locale);
    return transactionRows.some((transaction) => {
      const [year, month, day] = transaction.occurredOn.split("-").map(Number);
      const transactionDay = Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1);
      const transactionMerchant = (transaction.merchant || "").trim().toLocaleLowerCase(locale);
      return transaction.amount?.amountMinor === suggestion.amount?.amountMinor
        && Math.abs(transactionDay - suggestionDay) <= 86_400_000
        && merchant !== ""
        && transactionMerchant !== ""
        && (transactionMerchant.includes(merchant) || merchant.includes(transactionMerchant));
    });
  };

  const handleDismiss = (suggestion: Suggestion) => {
    Alert.alert(t("capture.dismissTitle"), t("capture.dismissBody"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("capture.dismiss"),
        style: "destructive",
        onPress: () => void dismiss.mutateAsync(suggestion.id).catch(() =>
          Alert.alert(t("common.loadFailed")),
        ),
      },
    ]);
  };

  const submit = async (input: {
    suggestion: Suggestion;
    accountId: string;
    categoryId: string;
  }) => {
    try {
      await confirm.mutateAsync(input);
      setSelectedSuggestion(null);
    } catch {
      Alert.alert(t("common.saveError"));
    }
  };

  if (suggestions.isPending && rows.length === 0) {
    return (
      <Screen>
        <View className="flex-1 items-center justify-center" testID="capture-inbox-loading">
          <Text className="text-13 text-neutral-600">{t("common.loadingEllipsis")}</Text>
        </View>
      </Screen>
    );
  }

  if (suggestions.isError && rows.length === 0) {
    return (
      <Screen>
        <View className="flex-1 justify-center gap-2.8 px-5.6" testID="capture-inbox-error">
          <Text className="text-13.5 text-neutral-600">{t("common.loadFailed")}</Text>
          <Button title={t("common.tryAgain")} onPress={() => void refresh()} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <View className="gap-lg px-5.5 pt-sm">
        <ScreenHeader
          title={t("capture.title")}
          kicker={t("capture.subtitle", { count: pendingCount.data ?? rows.length })}
        />
      </View>
      <View className="mx-5.5 mb-1.4 rounded-xl bg-neutral-100 px-3.5 py-2.1">
        <Text className="text-12.5 text-neutral-600">{t("capture.iosAndroidNote")}</Text>
      </View>
      {suggestions.isRefetchError ? (
        <View className="flex-row items-center justify-between gap-2.1 px-5.5 py-2.1">
          <Text className="flex-1 text-12.5 text-neutral-600">{t("common.loadFailed")}</Text>
          <Button title={t("common.tryAgain")} onPress={() => void refresh()} />
        </View>
      ) : null}
      <FlatList
        className="flex-1"
        contentContainerStyle={{ padding: 11.2, paddingBottom: 96, gap: 8.4, flexGrow: 1 }}
        data={rows}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl refreshing={suggestions.isRefetching} onRefresh={() => void refresh()} />
        }
        renderItem={({ item }) => (
          <SuggestionRow
            suggestion={item}
            duplicate={isDuplicate(item)}
            busy={confirm.isPending || dismiss.isPending}
            onEdit={setSelectedSuggestion}
            onDismiss={handleDismiss}
            t={t}
          />
        )}
        ListEmptyComponent={
          <View className="flex-1 justify-center" testID="capture-inbox-empty">
            <EmptyState title={t("capture.emptyTitle")} body={t("capture.emptyBody")} />
          </View>
        }
        onEndReached={() => {
          if (suggestions.hasNextPage && !suggestions.isFetchingNextPage) {
            void suggestions.fetchNextPage();
          }
        }}
        onEndReachedThreshold={0.5}
        ListFooterComponent={suggestions.isFetchNextPageError ? (
          <Button
            title={t("common.tryAgain")}
            onPress={() => void suggestions.fetchNextPage()}
            disabled={suggestions.isFetchingNextPage}
          />
        ) : suggestions.isFetchingNextPage ? (
          <Text className="py-3.5 text-center text-12.5 text-neutral-600">{t("common.loadingEllipsis")}</Text>
        ) : undefined}
      />
      <ConfirmSheet
        suggestion={selectedSuggestion}
        sharedAccounts={sharedAccounts}
        privateAccounts={privateAccounts}
        groups={groups}
        busy={confirm.isPending}
        onClose={() => setSelectedSuggestion(null)}
        onConfirm={(input) => void submit(input)}
        t={t}
      />
    </Screen>
  );
}
