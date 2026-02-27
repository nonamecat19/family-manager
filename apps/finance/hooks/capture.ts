import { parseAmount } from "@fm/api";
import { TransactionKind, type Account, type GroupNode } from "@fm/api/finance";
import { Direction, type Suggestion } from "@fm/api/capture";
import { useEffect, useMemo, useState } from "react";

import { amountInput } from "@/components/kit/money.ts";

export interface ConfirmInput {
  suggestion: Suggestion;
  accountId: string;
  categoryId: string;
}

export function useConfirmForm(
  suggestion: Suggestion | null,
  sharedAccounts: readonly Account[],
  privateAccounts: readonly Account[],
  groups: readonly GroupNode[],
  busy: boolean,
  onConfirm: (input: ConfirmInput) => void,
) {
  const accounts = [...sharedAccounts, ...privateAccounts];
  const [amount, setAmount] = useState("");
  const [merchant, setMerchant] = useState("");
  const [occurredOn, setOccurredOn] = useState("");
  const [direction, setDirection] = useState(Direction.DEBIT);
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [picker, setPicker] = useState<"account" | "category" | null>(null);

  useEffect(() => {
    if (!suggestion) return;
    const currency = suggestion.amount?.currencyCode || "UAH";
    setAmount(suggestion.amount ? amountInput({ amountMinor: Number(suggestion.amount.amountMinor), currencyCode: currency }) : "");
    setMerchant(suggestion.merchant);
    const date = suggestion.occurredAt ? new Date(Number(suggestion.occurredAt.seconds) * 1000) : new Date();
    const year = date.getFullYear().toString().padStart(4, "0");
    const month = (date.getMonth() + 1).toString().padStart(2, "0");
    const day = date.getDate().toString().padStart(2, "0");
    setOccurredOn(`${year}-${month}-${day}`);
    setDirection(suggestion.direction === Direction.CREDIT ? Direction.CREDIT : Direction.DEBIT);
    setAccountId(suggestion.suggestedAccountId);
    setCategoryId(suggestion.suggestedCategoryId);
    setPicker(null);
  }, [suggestion?.id]);

  const categoryGroups = useMemo(
    () => groups.filter((node) => node.group?.kind === (direction === Direction.CREDIT ? TransactionKind.INCOME : TransactionKind.EXPENSE)),
    [groups, direction],
  );
  const visibleCategoryId = categoryGroups.some((node) => node.categories.some((category) => category.id === categoryId))
    ? categoryId
    : (categoryGroups[0]?.categories[0]?.id ?? "");
  const account = accounts.find((item) => item.id === accountId) ?? accounts[0];
  const category = categoryGroups.flatMap((node) => node.categories).find((item) => item.id === visibleCategoryId);
  const currency = account?.currencyCode || suggestion?.amount?.currencyCode || "UAH";
  const parsedAmount = parseAmount(amount, currency);
  const dateParts = occurredOn.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const parsedDate = dateParts ? new Date(`${occurredOn}T00:00:00`) : null;
  const validDate = Boolean(
    dateParts &&
      parsedDate &&
      !Number.isNaN(parsedDate.getTime()) &&
      parsedDate.getFullYear() === Number(dateParts[1]) &&
      parsedDate.getMonth() + 1 === Number(dateParts[2]) &&
      parsedDate.getDate() === Number(dateParts[3]),
  );
  const canConfirm = Boolean(
    suggestion &&
      suggestion.amount &&
      suggestion.occurredAt &&
      parsedAmount &&
      parsedAmount.amountMinor > 0 &&
      account &&
      visibleCategoryId &&
      merchant.trim() &&
      validDate &&
      !busy,
  );

  const confirm = () => {
    if (!suggestion || !canConfirm || !parsedAmount) return;
    const date = new Date(`${occurredOn}T00:00:00`);
    const updated: Suggestion = {
      ...suggestion,
      amount: suggestion.amount ? { ...suggestion.amount, amountMinor: BigInt(parsedAmount.amountMinor), currencyCode: currency } : undefined,
      merchant: merchant.trim(),
      direction,
      occurredAt: suggestion.occurredAt ? { ...suggestion.occurredAt, seconds: BigInt(Math.floor(date.getTime() / 1000)), nanos: 0 } : undefined,
    };
    onConfirm({ suggestion: updated, accountId: account!.id, categoryId: visibleCategoryId });
  };

  return {
    amount,
    setAmount,
    merchant,
    setMerchant,
    occurredOn,
    setOccurredOn,
    direction: direction === Direction.CREDIT ? ("credit" as const) : ("debit" as const),
    setDirection: (next: "debit" | "credit") => setDirection(next === "credit" ? Direction.CREDIT : Direction.DEBIT),
    account,
    category,
    categoryGroups,
    visibleCategoryId,
    currency,
    canConfirm,
    confirm,
    picker,
    setPicker,
    pickAccount: (id: string) => {
      setAccountId(id);
      setPicker(null);
    },
    pickCategory: (id: string) => {
      setCategoryId(id);
      setPicker(null);
    },
  };
}
