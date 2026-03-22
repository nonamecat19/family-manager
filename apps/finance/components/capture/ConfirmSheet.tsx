import {
  Direction,
  parseAmount,
  TransactionKind,
  type Account,
  type GroupNode,
  type Suggestion,
} from "@fm/api";
import { Badge, Button, Field, Sheet } from "@fm/ui";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { amountInput } from "@/components/kit";
import { AccountSheet, CategorySheet } from "@/components/screens/add-transaction/pickers";
import type { Translate } from "@/components/kit";

interface ConfirmSheetProps {
  suggestion: Suggestion | null;
  sharedAccounts: readonly Account[];
  privateAccounts: readonly Account[];
  groups: readonly GroupNode[];
  busy: boolean;
  onClose: () => void;
  onConfirm: (input: {
    suggestion: Suggestion;
    accountId: string;
    categoryId: string;
  }) => void;
  t: Translate;
}

export function ConfirmSheet({
  suggestion,
  sharedAccounts,
  privateAccounts,
  groups,
  busy,
  onClose,
  onConfirm,
  t,
}: ConfirmSheetProps) {
  const accounts = [...sharedAccounts, ...privateAccounts];
  const [amount, setAmount] = useState("");
  const [merchant, setMerchant] = useState("");
  const [occurredOn, setOccurredOn] = useState("");
  const [direction, setDirection] = useState(Direction.DEBIT);
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [accountSheet, setAccountSheet] = useState(false);
  const [categorySheet, setCategorySheet] = useState(false);

  useEffect(() => {
    if (!suggestion) return;
    const currency = suggestion.amount?.currencyCode || "UAH";
    setAmount(
      suggestion.amount
        ? amountInput({ amountMinor: Number(suggestion.amount.amountMinor), currencyCode: currency })
        : "",
    );
    setMerchant(suggestion.merchant);
    const date = suggestion.occurredAt
      ? new Date(Number(suggestion.occurredAt.seconds) * 1000)
      : new Date();
    const year = date.getFullYear().toString().padStart(4, "0");
    const month = (date.getMonth() + 1).toString().padStart(2, "0");
    const day = date.getDate().toString().padStart(2, "0");
    setOccurredOn(`${year}-${month}-${day}`);
    setDirection(suggestion.direction === Direction.CREDIT ? Direction.CREDIT : Direction.DEBIT);
    setAccountId(suggestion.suggestedAccountId);
    setCategoryId(suggestion.suggestedCategoryId);
    setAccountSheet(false);
    setCategorySheet(false);
  }, [suggestion?.id]);

  const categoryGroups = useMemo(
    () => groups.filter((node) => node.group?.kind === (direction === Direction.CREDIT
      ? TransactionKind.INCOME
      : TransactionKind.EXPENSE)),
    [groups, direction],
  );
  const visibleCategoryId = categoryGroups.some((node) =>
    node.categories.some((category) => category.id === categoryId),
  ) ? categoryId : categoryGroups[0]?.categories[0]?.id ?? "";
  const account = accounts.find((item) => item.id === accountId) ?? accounts[0];
  const category = categoryGroups.flatMap((node) => node.categories).find((item) => item.id === visibleCategoryId);
  const currency = account?.currencyCode || suggestion?.amount?.currencyCode || "UAH";
  const parsedAmount = parseAmount(amount, currency);
  const dateParts = occurredOn.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const parsedDate = dateParts ? new Date(`${occurredOn}T00:00:00`) : null;
  const validDate = Boolean(
    dateParts
      && parsedDate
      && !Number.isNaN(parsedDate.getTime())
      && parsedDate.getFullYear() === Number(dateParts[1])
      && parsedDate.getMonth() + 1 === Number(dateParts[2])
      && parsedDate.getDate() === Number(dateParts[3]),
  );
  const canConfirm = Boolean(
    suggestion
      && suggestion.amount
      && suggestion.occurredAt
      && parsedAmount
      && parsedAmount.amountMinor > 0
      && account
      && visibleCategoryId
      && merchant.trim()
      && validDate
      && !busy,
  );

  const confirm = () => {
    if (!suggestion || !canConfirm || !parsedAmount) return;
    const date = new Date(`${occurredOn}T00:00:00`);
    const updated: Suggestion = {
      ...suggestion,
      amount: suggestion.amount
        ? {
            ...suggestion.amount,
            amountMinor: BigInt(parsedAmount.amountMinor),
            currencyCode: currency,
          }
        : undefined,
      merchant: merchant.trim(),
      direction,
      occurredAt: suggestion.occurredAt
        ? {
            ...suggestion.occurredAt,
            seconds: BigInt(Math.floor(date.getTime() / 1000)),
            nanos: 0,
          }
        : undefined,
    };
    onConfirm({ suggestion: updated, accountId: account!.id, categoryId: visibleCategoryId });
  };

  return (
    <>
      <Sheet
        visible={suggestion !== null}
        onClose={onClose}
        title={t("common.edit")}
      >
        {suggestion ? (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="gap-3.5 pb-3.5">
            <View className="flex-row gap-1.4">
              <Button
                title={t("capture.direction.debit")}
                tone={direction === Direction.DEBIT ? "primary" : "quiet"}
                onPress={() => setDirection(Direction.DEBIT)}
                disabled={busy}
              />
              <Button
                title={t("capture.direction.credit")}
                tone={direction === Direction.CREDIT ? "primary" : "quiet"}
                onPress={() => setDirection(Direction.CREDIT)}
                disabled={busy}
              />
            </View>
            <Field
              label={currency}
              value={amount}
              onChangeText={setAmount}
              keyboardType="decimal-pad"
              inputMode="decimal"
              editable={!busy}
            />
            <Field
              label={t("common.edit")}
              value={merchant}
              onChangeText={setMerchant}
              placeholder={t("capture.unknownMerchant")}
              editable={!busy}
              autoCapitalize="sentences"
            />
            <Field
              label="YYYY-MM-DD"
              value={occurredOn}
              onChangeText={setOccurredOn}
              editable={!busy}
              autoCapitalize="none"
            />
            <View className="gap-1.4">
              <Text className="text-12 text-neutral-600">{t("common.accountCount", { count: 1 })}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={account?.name ?? t("capture.noAccountOrCategory")}
                onPress={() => setAccountSheet(true)}
                className="min-h-12 justify-center rounded-xl border border-divider bg-surface px-3.5"
                disabled={busy}
              >
                <Text className="text-14.5 text-neutral-900">
                  {account?.name ?? t("capture.noAccountOrCategory")}
                </Text>
              </Pressable>
            </View>
            <View className="gap-1.4">
              <Text className="text-12 text-neutral-600">{t("common.categoryCount", { count: 1 })}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={category?.name ?? t("capture.noAccountOrCategory")}
                onPress={() => setCategorySheet(true)}
                className="min-h-12 justify-center rounded-xl border border-divider bg-surface px-3.5"
                disabled={busy}
              >
                <Text className="text-14.5 text-neutral-900">
                  {category?.name ?? t("capture.noAccountOrCategory")}
                </Text>
              </Pressable>
            </View>
            {suggestion.cardHint ? <Badge label={suggestion.cardHint} tone="neutral" /> : null}
            <Button
              title={busy ? t("capture.confirming") : t("capture.confirm")}
              onPress={confirm}
              disabled={!canConfirm}
              busy={busy}
            />
          </ScrollView>
        ) : null}
      </Sheet>
      <AccountSheet
        visible={accountSheet}
        onClose={() => setAccountSheet(false)}
        title={t("common.accountCount", { count: accounts.length })}
        shared={sharedAccounts}
        privateOwn={privateAccounts}
        sharedLabel={t("common.accountCount", { count: 1 })}
        privateLabel={t("common.accountCount", { count: accounts.length })}
        selectedId={account?.id ?? ""}
        onSelect={(id) => {
          setAccountId(id);
          setAccountSheet(false);
        }}
      />
      <CategorySheet
        visible={categorySheet}
        onClose={() => setCategorySheet(false)}
        title={t("common.categoryCount", { count: 1 })}
        groups={categoryGroups}
        selectedCategoryId={visibleCategoryId}
        onSelect={(_, id) => {
          setCategoryId(id);
          setCategorySheet(false);
        }}
      />
    </>
  );
}
