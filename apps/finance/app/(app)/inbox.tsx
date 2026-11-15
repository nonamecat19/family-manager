import { useAccounts, useCategoryTree, useTransactions } from "@fm/api/finance";
import {
  Direction,
  SuggestionStatus,
  useConfirmSuggestion,
  useDismissSuggestion,
  usePendingSuggestionsCount,
  useSuggestions,
  type Suggestion,
} from "@fm/api/capture";
import { useMemo, useState } from "react";
import { ConfirmForm, OptionList, SuggestionRow } from "@fm/ui/finance";
import { Box, Button, EmptyState, Inline, List, Loading, Screen, ScreenHeader, Sheet, Stack, Text, showAlert } from "@fm/ui";

import { useI18n } from "@/i18n";
import { suggestionConfirmationStore } from "@/providers/capture/confirmationStore.ts";
import { formatMoney } from "@/lib/money.ts";
import { pendingCountLabel } from "@/lib/pendingCount.ts";
import { useConfirmForm, type ConfirmInput } from "@/hooks/capture.ts";
import { accountSections, categorySections } from "@/hooks/pickers.ts";

export default function CaptureInboxScreen() {
  const { t, locale, format } = useI18n();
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
    const suggestionDay = Date.UTC(occurredAt.getFullYear(), occurredAt.getMonth(), occurredAt.getDate());
    const merchant = suggestion.merchant.trim().toLocaleLowerCase(locale);
    return transactionRows.some((transaction) => {
      const [year, month, day] = transaction.occurredOn.split("-").map(Number);
      const transactionDay = Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1);
      const transactionMerchant = (transaction.merchant || "").trim().toLocaleLowerCase(locale);
      return (
        transaction.amount?.amountMinor === suggestion.amount?.amountMinor &&
        Math.abs(transactionDay - suggestionDay) <= 86_400_000 &&
        merchant !== "" &&
        transactionMerchant !== "" &&
        (transactionMerchant.includes(merchant) || merchant.includes(transactionMerchant))
      );
    });
  };

  const handleDismiss = (suggestion: Suggestion) => {
    showAlert(t("capture.dismissTitle"), t("capture.dismissBody"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("capture.dismiss"),
        style: "destructive",
        onPress: () => void dismiss.mutateAsync(suggestion.id).catch(() => showAlert(t("common.loadFailed"))),
      },
    ]);
  };

  const submit = async (input: ConfirmInput) => {
    try {
      await confirm.mutateAsync(input);
      setSelectedSuggestion(null);
    } catch {
      showAlert(t("common.saveError"));
    }
  };

  const form = useConfirmForm(selectedSuggestion, sharedAccounts, privateAccounts, groups, confirm.isPending, (input) => void submit(input));

  if (suggestions.isPending && rows.length === 0) {
    return (
      <Screen>
        <Stack grow justify="center" testID="capture-inbox-loading">
          <Loading label={t("common.loadingEllipsis")} />
        </Stack>
      </Screen>
    );
  }

  if (suggestions.isError && rows.length === 0) {
    return (
      <Screen>
        <Stack grow justify="center" gap="md" paddingX="xl" testID="capture-inbox-error">
          <Text variant="small" tone="muted">
            {t("common.loadFailed")}
          </Text>
          <Button title={t("common.tryAgain")} onPress={() => void refresh()} />
        </Stack>
      </Screen>
    );
  }

  return (
    <Screen>
      <Stack gap="md" paddingX="xl" paddingY="sm">
        <ScreenHeader title={t("capture.title")} kicker={pendingCountLabel(t, pendingCount.data, rows.length, suggestions.hasNextPage)} />
        <Box background="sunken" radius="md" paddingX="md" paddingY="sm">
          <Text variant="note" tone="muted">
            {t("capture.iosAndroidNote")}
          </Text>
        </Box>
        {suggestions.isRefetchError ? (
          <Inline justify="between" gap="sm">
            <Text variant="note" tone="muted">
              {t("common.loadFailed")}
            </Text>
            <Button title={t("common.tryAgain")} onPress={() => void refresh()} />
          </Inline>
        ) : null}
      </Stack>
      <List
        items={rows}
        keyOf={(item) => item.id}
        padding="md"
        gap="sm"
        refreshing={suggestions.isRefetching}
        onRefresh={() => void refresh()}
        onEndReached={() => {
          if (suggestions.hasNextPage && !suggestions.isFetchingNextPage) void suggestions.fetchNextPage();
        }}
        loadingMore={suggestions.isFetchingNextPage}
        footer={
          suggestions.isFetchNextPageError ? (
            <Button title={t("common.tryAgain")} onPress={() => void suggestions.fetchNextPage()} disabled={suggestions.isFetchingNextPage} />
          ) : undefined
        }
        empty={
          <Stack grow justify="center" testID="capture-inbox-empty">
            <EmptyState title={t("capture.emptyTitle")} body={t("capture.emptyBody")} />
          </Stack>
        }
        renderItem={(item) => {
          const money = item.amount ? { amountMinor: Number(item.amount.amountMinor), currencyCode: item.amount.currencyCode || "UAH" } : null;
          const direction = item.direction === Direction.CREDIT ? t("capture.direction.credit") : t("capture.direction.debit");
          return (
            <SuggestionRow
              testID={`capture-suggestion-${item.id}`}
              merchant={item.merchant || t("capture.unknownMerchant")}
              detail={item.cardHint ? `${direction} · ${item.cardHint}` : direction}
              amount={money ? `${item.direction === Direction.DEBIT ? "−" : "+"}${formatMoney(money)}` : t("common.none")}
              date={item.occurredAt ? format.date(Number(item.occurredAt.seconds) * 1000) : undefined}
              duplicate={isDuplicate(item) ? { label: t("capture.possibleDuplicate"), body: t("capture.possibleDuplicateDesc") } : undefined}
              busy={confirm.isPending || dismiss.isPending}
              confirmLabel={t("capture.confirm")}
              dismissLabel={t("capture.dismiss")}
              onConfirm={() => setSelectedSuggestion(item)}
              onDismiss={() => handleDismiss(item)}
            />
          );
        }}
      />

      <Sheet visible={selectedSuggestion !== null && form.picker === null} onClose={() => setSelectedSuggestion(null)} title={t("common.edit")} scroll>
        {selectedSuggestion ? (
          <ConfirmForm
            strings={{
              debit: t("capture.direction.debit"),
              credit: t("capture.direction.credit"),
              merchant: t("capture.merchant"),
              merchantPlaceholder: t("capture.unknownMerchant"),
              date: t("capture.dateFormat"),
              account: t("add.account"),
              category: t("add.category"),
              none: t("capture.noAccountOrCategory"),
              confirm: t("capture.confirm"),
              confirming: t("capture.confirming"),
            }}
            direction={form.direction}
            onDirection={form.setDirection}
            currency={form.currency}
            amount={form.amount}
            onChangeAmount={form.setAmount}
            merchant={form.merchant}
            onChangeMerchant={form.setMerchant}
            date={form.occurredOn}
            onChangeDate={form.setOccurredOn}
            account={form.account?.name}
            onPickAccount={() => form.setPicker("account")}
            category={form.category?.name}
            onPickCategory={() => form.setPicker("category")}
            cardHint={selectedSuggestion.cardHint || undefined}
            busy={confirm.isPending}
            canConfirm={form.canConfirm}
            onConfirm={form.confirm}
          />
        ) : null}
      </Sheet>
      <Sheet visible={selectedSuggestion !== null && form.picker === "account"} onClose={() => form.setPicker(null)} title={t("add.account")} scroll>
        <OptionList sections={accountSections(t, sharedAccounts, privateAccounts)} selectedId={form.account?.id ?? ""} onSelect={form.pickAccount} />
      </Sheet>
      <Sheet visible={selectedSuggestion !== null && form.picker === "category"} onClose={() => form.setPicker(null)} title={t("add.category")} scroll>
        <OptionList sections={categorySections(form.categoryGroups)} selectedId={form.visibleCategoryId} onSelect={form.pickCategory} />
      </Sheet>
    </Screen>
  );
}
