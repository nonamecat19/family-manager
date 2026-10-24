import { useAccounts, useCategoryTree, TransactionKind } from "@fm/api/finance";
import {
  SuggestionStatus,
  Direction,
  useConfirmSuggestion,
  useDismissSuggestion,
  usePendingSuggestionsCount,
  useSuggestions,
  type Suggestion,
  type CaptureMoney,
} from "@fm/api/capture";
import { useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { Alert, RefreshControl, ScrollView, Text, View } from "react-native";

import { useI18n } from "@/components/i18n";
import { Card, formatMoney, type Translate } from "@/components/kit";
import { Badge, Button, EmptyState, Screen, ScreenHeader } from "@fm/ui";
import { suggestionConfirmationStore } from "../../../components/capture/confirmationStore.ts";

export default function CaptureInboxScreen() {
  const { t } = useI18n();
  useLocalSearchParams<{ suggestionId?: string }>();

  const [refreshing, setRefreshing] = useState(false);

  const suggestions = useSuggestions(SuggestionStatus.PENDING);
  const pendingCount = usePendingSuggestionsCount();
  const confirmMutation = useConfirmSuggestion(suggestionConfirmationStore);
  const dismissMutation = useDismissSuggestion();

  const accounts = useAccounts();
  const sharedAccounts = accounts.data?.shared ?? [];
  const privateAccounts = accounts.data?.privateOwn ?? [];

  const tree = useCategoryTree();
  const groups = tree.data ?? [];

  const onRefresh = async () => {
    setRefreshing(true);
    await suggestions.refetch();
    await pendingCount.refetch();
    setRefreshing(false);
  };

  const handleConfirm = async (suggestion: Suggestion) => {
    if (!suggestion.amount) return;

    const categoryKind = suggestion.direction === Direction.CREDIT
      ? TransactionKind.INCOME
      : TransactionKind.EXPENSE;
    const categoryGroups = groups.filter((g) => g.group?.kind === categoryKind);
    const selectedAccount = sharedAccounts[0] ?? privateAccounts[0];
    const selectedCategory = categoryGroups[0]?.categories[0];

    if (!selectedAccount || !selectedCategory) {
      Alert.alert(t("capture.noAccountOrCategory"));
      return;
    }

    try {
      await confirmMutation.mutateAsync({
        suggestion,
        accountId: selectedAccount.id,
        categoryId: selectedCategory.id,
      });
    } catch {
      // error handled by mutation
    }
  };

  const handleDismiss = async (suggestion: Suggestion) => {
    Alert.alert(
      t("capture.dismissTitle"),
      t("capture.dismissBody"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("common.dismiss"),
          style: "destructive",
          onPress: async () => {
            try {
              await dismissMutation.mutateAsync(suggestion.id);
            } catch {
              // error handled by mutation
            }
          },
        },
      ],
    );
  };

  const formatAmount = (money: CaptureMoney | undefined, currency: string): string => {
    if (!money) return "";
    // Convert capture.v1.Money to finance.v1.Money format
    const financeMoney = { amountMinor: Number(money.amountMinor), currencyCode: money.currencyCode || currency };
    return formatMoney(financeMoney);
  };

  const getDirectionLabel = (direction: Direction, t: Translate): string => {
    switch (direction) {
      case Direction.DEBIT:
        return t("capture.direction.debit");
      case Direction.CREDIT:
        return t("capture.direction.credit");
      default:
        return t("common.none");
    }
  };

  const getStatusBadge = (status: SuggestionStatus) => {
    switch (status) {
      case SuggestionStatus.PENDING:
        return { label: t("capture.status.pending"), tone: "neutral" as const };
      case SuggestionStatus.CONFIRMED:
        return { label: t("capture.status.confirmed"), tone: "accent" as const };
      case SuggestionStatus.DISMISSED:
        return { label: t("capture.status.dismissed"), tone: "neutral" as const };
      default:
        return { label: t("capture.status.unknown"), tone: "neutral" as const };
    }
  };

  const data = suggestions.data;
  const allSuggestions = useMemo(() => data?.pages.flat() ?? [], [data?.pages]);

  if (suggestions.isPending && allSuggestions.length === 0) {
    return (
      <Screen>
        <View className="flex-1 items-center justify-center">
          <Text className="text-13 text-neutral-600">{t("common.loadingEllipsis")}</Text>
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <View className="gap-lg px-5.5 pt-sm">
        <ScreenHeader
          title={t("capture.title")}
          kicker={t("capture.subtitle", { count: pendingCount.data ?? allSuggestions.length })}
        />
      </View>

      {allSuggestions.length === 0 ? (
        <View className="flex-1 px-4.2">
          <EmptyState
            title={t("capture.emptyTitle")}
            body={t("capture.emptyBody")}
          />
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 11.2, paddingBottom: 96, gap: 8.4 }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={["#0066CC"]} />
          }
        >
          {allSuggestions.map((suggestion) => (
            <CaptureSuggestionCard
              key={suggestion.id}
              suggestion={suggestion}
              currency={suggestion.amount?.currencyCode ?? "UAH"}
              onConfirm={handleConfirm}
              onDismiss={handleDismiss}
              t={t}
              getDirectionLabel={getDirectionLabel}
              getStatusBadge={getStatusBadge}
              formatAmount={formatAmount}
              confirming={confirmMutation.isPending && confirmMutation.variables?.suggestion.id === suggestion.id}
              dismissing={dismissMutation.isPending && dismissMutation.variables === suggestion.id}
            />
          ))}
        </ScrollView>
      )}
    </Screen>
  );
}

interface CaptureSuggestionCardProps {
  suggestion: Suggestion;
  currency: string;
  onConfirm: (suggestion: Suggestion) => void;
  onDismiss: (suggestion: Suggestion) => void;
  t: Translate;
  getDirectionLabel: (direction: Direction, t: Translate) => string;
  getStatusBadge: (status: SuggestionStatus) => { label: string; tone: "neutral" | "accent" | "danger" };
  formatAmount: (money: CaptureMoney | undefined, currency: string) => string;
  confirming: boolean;
  dismissing: boolean;
}

function CaptureSuggestionCard({
  suggestion,
  currency,
  onConfirm,
  onDismiss,
  t,
  getDirectionLabel,
  getStatusBadge,
  formatAmount,
  confirming,
  dismissing,
}: CaptureSuggestionCardProps) {
  const { format } = useI18n();
  const amount = formatAmount(suggestion.amount, currency);
  const directionLabel = getDirectionLabel(suggestion.direction, t);
  const merchant = suggestion.merchant || t("capture.unknownMerchant");
  const cardHint = suggestion.cardHint ?? "";
  const parserLabel = suggestion.parserId || t("capture.unknownParser");

  const statusBadge = getStatusBadge(suggestion.status);

  return (
    <Card className="gap-2.1">
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center gap-2.1">
          <View className="flex-shrink-0">
            <Badge label={statusBadge.label} tone={statusBadge.tone} />
          </View>
          <View className="gap-0.35">
            <Text className="text-14.5 font-medium text-neutral-900">{merchant}</Text>
            <Text className="text-12 text-neutral-600">{parserLabel}</Text>
          </View>
        </View>
        <Text className="text-16 font-semibold text-neutral-900 text-right">
          {suggestion.direction === Direction.DEBIT ? "-" : "+"}{amount}
        </Text>
      </View>

      <View className="flex-row items-center gap-2.1 text-12 text-neutral-600">
        <Text>{directionLabel}</Text>
        {cardHint && <Text>• {cardHint}</Text>}
        {suggestion.occurredAt && (
          <Text>
            • {format.date(Number(suggestion.occurredAt.seconds) * 1000)}
          </Text>
        )}
      </View>

      <View className="flex-row items-center gap-1.4 pt-0.7">
        <Button
          tone="quiet"
          title={confirming ? t("capture.confirming") : t("capture.confirm")}
          onPress={() => onConfirm(suggestion)}
          disabled={confirming || dismissing}
        />
        <Button
          tone="quiet"
          title={dismissing ? t("capture.dismissing") : t("capture.dismiss")}
          onPress={() => onDismiss(suggestion)}
          disabled={confirming || dismissing}
        />
      </View>
    </Card>
  );
}
