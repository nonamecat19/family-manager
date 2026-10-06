import { fromWire, money, parseAmount, toErrorText, toISODate } from "@fm/api";
import { AccountKind, AccountVisibility, useCreateAccount, useTransferBetweenAccounts, type Account } from "@fm/api/finance";
import { useMemo, useState } from "react";

import { useI18n } from "@/components/i18n";
import { formatMoney } from "@/components/kit/money.ts";

export function useNewAccountForm(currencyCode: string, onClose: () => void) {
  const { t } = useI18n();
  const create = useCreateAccount();
  const [name, setName] = useState("");
  const [shared, setShared] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setName("");
    setShared(true);
    setError(null);
    onClose();
  };

  const submit = async () => {
    const trimmed = name.trim();
    if (trimmed === "") return;
    setError(null);
    try {
      await create.mutateAsync({
        name: trimmed,
        kind: AccountKind.CASH,
        visibility: shared ? AccountVisibility.SHARED : AccountVisibility.PRIVATE,
        currencyCode,
        openingBalance: money(0, currencyCode),
        icon: shared ? "wallet" : "piggy-bank",
        excludedFromFamilyTotal: !shared,
      });
      close();
    } catch (e) {
      setError(toErrorText(e, t("add.saveError")));
    }
  };

  return {
    name,
    setName,
    shared,
    setShared,
    error,
    canSave: name.trim() !== "" && !create.isPending,
    close,
    submit: () => void submit(),
  };
}

const KIND_ICON: Record<number, string> = {
  0: "wallet",
  1: "money",
  2: "credit-card",
  3: "credit-card",
  4: "piggy-bank",
  5: "currency-btc",
  6: "receipt",
};

export function accountIcon(account: Account): string {
  return account.icon || (KIND_ICON[account.kind] ?? "wallet");
}

export function accountChoice(account: Account) {
  return { id: account.id, name: account.name, balance: formatMoney(fromWire(account.balance, account.currencyCode)) };
}

export function useTransferForm(accounts: readonly Account[], onClose: () => void) {
  const { t } = useI18n();
  const transfer = useTransferBetweenAccounts();
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);

  const from = accounts.find((a) => a.id === fromId);
  const currency = from?.currencyCode ?? accounts[0]?.currencyCode ?? "UAH";
  const targets = useMemo(() => accounts.filter((a) => a.id !== fromId && a.currencyCode === currency), [accounts, fromId, currency]);
  const parsed = parseAmount(amount, currency);
  const canSave = from != null && toId !== "" && parsed != null && parsed.amountMinor > 0 && !transfer.isPending;

  const close = () => {
    setFromId("");
    setToId("");
    setAmount("");
    setError(null);
    onClose();
  };

  const submit = async () => {
    if (!from || !parsed) return;
    setError(null);
    try {
      await transfer.mutateAsync({ fromAccountId: from.id, toAccountId: toId, amount: parsed, occurredOn: toISODate(new Date()) });
      close();
    } catch (e) {
      setError(toErrorText(e, t("add.saveError")));
    }
  };

  return {
    sources: accounts.map(accountChoice),
    targets: targets.map(accountChoice),
    fromId,
    toId,
    onFrom: (id: string) => {
      setFromId(id);
      setToId("");
    },
    onTo: setToId,
    amount,
    setAmount,
    error,
    canSave,
    close,
    submit: () => void submit(),
  };
}
