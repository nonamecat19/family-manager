import { fromWire, isISODate, parseAmount, toErrorText, toISODate, type Money } from "@fm/api";
import {
  RecurrenceUnit,
  ReminderKind,
  TransactionKind,
  TransactionType,
  useAccounts,
  useCategoryTree,
  useCreateRecurringPayment,
  useCreateTemplate,
  useUpdateTemplate,
  useUpsertReminder,
  type QuickTemplate,
  type RecurringPayment,
} from "@fm/api/finance";
import type { IconName } from "@fm/ui";
import { useMemo, useState } from "react";

import { useI18n } from "@/components/i18n";
import type { Translate } from "@/components/kit/format.ts";
import { amountInput } from "@/components/kit/money.ts";

export function cadenceLabel(t: Translate, payment: RecurringPayment): string {
  const interval = payment.cadence?.interval ?? 1;
  const unit = payment.cadence?.unit ?? RecurrenceUnit.MONTH;
  const key =
    unit === RecurrenceUnit.DAY
      ? "recurring.everyDay"
      : unit === RecurrenceUnit.WEEK
        ? "recurring.everyWeek"
        : unit === RecurrenceUnit.YEAR
          ? "recurring.everyYear"
          : "recurring.everyMonth";
  const cadence = t(key, { count: interval });
  return payment.active ? cadence : t("recurring.pausedWith", { cadence });
}

type Unit = "week" | "month" | "year";

export function useNewRecurring(currency: string, onClose: () => void) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [amountText, setAmountText] = useState("");
  const [unit, setUnit] = useState<Unit>("month");
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [nextDueOn, setNextDueOn] = useState(() => toISODate(new Date()));
  const [autoPost, setAutoPost] = useState(false);
  const [picker, setPicker] = useState<"account" | "category" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const accounts = useAccounts();
  const tree = useCategoryTree({ kind: TransactionKind.EXPENSE });
  const create = useCreateRecurringPayment();

  const selectable = useMemo(() => [...(accounts.data?.shared ?? []), ...(accounts.data?.privateOwn ?? [])], [accounts.data]);
  const account = selectable.find((a) => a.id === accountId) ?? selectable[0];
  const currencyCode = account?.currencyCode || currency;
  const amount: Money | null = parseAmount(amountText, currencyCode);
  const groups = tree.data ?? [];
  const category = groups.flatMap((node) => node.categories).find((c) => c.id === categoryId);

  const save = async () => {
    setError(null);
    if (name.trim() === "") {
      setError(t("recurring.nameRequired"));
      return;
    }
    if (!amount || amount.amountMinor === 0) {
      setError(t("add.amountRequired"));
      return;
    }
    if (categoryId === "" || !account) {
      setError(t("add.categoryRequired"));
      return;
    }
    if (!isISODate(nextDueOn)) {
      setError(t("recurring.nextDueInvalid"));
      return;
    }
    try {
      await create.mutateAsync({
        name: name.trim(),
        amount,
        type: TransactionType.EXPENSE,
        categoryId,
        accountId: account.id,
        cadence: { interval: 1, unit: unit === "week" ? RecurrenceUnit.WEEK : unit === "year" ? RecurrenceUnit.YEAR : RecurrenceUnit.MONTH },
        nextDueOn,
        autoPost,
      });
      setName("");
      setAmountText("");
      onClose();
    } catch (e) {
      setError(toErrorText(e, t("recurring.saveError")));
    }
  };

  return {
    name,
    setName,
    amountText,
    setAmountText,
    amountInvalid: error === t("add.amountRequired"),
    unit,
    setUnit: (id: string) => setUnit(id as Unit),
    nextDueOn,
    setNextDueOn,
    autoPost,
    setAutoPost,
    currencyCode,
    account,
    category,
    categoryId,
    groups,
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
    shared: accounts.data?.shared ?? [],
    privateOwn: accounts.data?.privateOwn ?? [],
    error,
    busy: create.isPending,
    save: () => void save(),
  };
}

type ReminderChoice = "budget" | "recurring" | "custom";

export function reminderKindKey(kind: ReminderKind) {
  if (kind === ReminderKind.BUDGET_EXCEEDED) return "reminders.kindBudget" as const;
  if (kind === ReminderKind.RECURRING_DUE) return "reminders.kindRecurring" as const;
  return "reminders.kindCustom" as const;
}

export function reminderKindIcon(kind: ReminderKind): IconName {
  if (kind === ReminderKind.BUDGET_EXCEEDED) return "target";
  if (kind === ReminderKind.RECURRING_DUE) return "arrows-clockwise";
  return "bell";
}

export function useNewReminder(onClose: () => void) {
  const { t } = useI18n();
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<ReminderChoice>("custom");
  const [error, setError] = useState<string | null>(null);
  const upsert = useUpsertReminder();

  const save = async () => {
    setError(null);
    if (title.trim() === "") {
      setError(t("reminders.titleRequired"));
      return;
    }
    try {
      await upsert.mutateAsync({
        title: title.trim(),
        kind: kind === "budget" ? ReminderKind.BUDGET_EXCEEDED : kind === "recurring" ? ReminderKind.RECURRING_DUE : ReminderKind.CUSTOM,
        enabled: true,
      });
      setTitle("");
      onClose();
    } catch (e) {
      setError(toErrorText(e, t("reminders.saveError")));
    }
  };

  return { title, setTitle, kind, setKind: (id: string) => setKind(id as ReminderChoice), error, busy: upsert.isPending, save: () => void save() };
}

type Kind = "expense" | "income";

export function useTemplateForm(visible: boolean, template: QuickTemplate | null, currency: string, onClose: () => void) {
  const { t } = useI18n();
  const [label, setLabel] = useState("");
  const [amountText, setAmountText] = useState("");
  const [kind, setKind] = useState<Kind>("expense");
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [picker, setPicker] = useState<"account" | "category" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seededFor, setSeededFor] = useState<string | null>(null);

  const accounts = useAccounts();
  const tree = useCategoryTree({ kind: kind === "expense" ? TransactionKind.EXPENSE : TransactionKind.INCOME });
  const create = useCreateTemplate();
  const update = useUpdateTemplate();

  const selectable = useMemo(() => [...(accounts.data?.shared ?? []), ...(accounts.data?.privateOwn ?? [])], [accounts.data]);
  const groups = tree.data ?? [];

  const openKey = visible ? (template?.id ?? "new") : null;
  if (openKey !== seededFor) {
    setSeededFor(openKey);
    setLabel(template?.label ?? "");
    setAmountText(template?.amount ? amountInput(fromWire(template.amount, currency)) : "");
    setKind(template?.type === TransactionType.INCOME ? "income" : "expense");
    setAccountId(template?.accountId ?? "");
    setCategoryId(template?.categoryId ?? "");
    setError(null);
  }

  const account = selectable.find((a) => a.id === accountId) ?? selectable[0];
  const currencyCode = account?.currencyCode || currency;
  const amount: Money | null = parseAmount(amountText, currencyCode);
  const category = groups.flatMap((node) => node.categories).find((c) => c.id === categoryId);

  const save = async () => {
    setError(null);
    if (label.trim() === "") {
      setError(t("templates.labelRequired"));
      return;
    }
    if (!amount || amount.amountMinor === 0) {
      setError(t("add.amountRequired"));
      return;
    }
    if (categoryId === "" || !account) {
      setError(t("add.categoryRequired"));
      return;
    }
    try {
      if (template) {
        await update.mutateAsync({ templateId: template.id, label: label.trim(), amount, categoryId, accountId: account.id });
      } else {
        await create.mutateAsync({
          label: label.trim(),
          amount,
          type: kind === "expense" ? TransactionType.EXPENSE : TransactionType.INCOME,
          categoryId,
          accountId: account.id,
        });
      }
      onClose();
    } catch (e) {
      setError(toErrorText(e, t("templates.saveError")));
    }
  };

  return {
    label,
    setLabel,
    kind,
    setKind: (id: string) => {
      setKind(id as Kind);
      setCategoryId("");
    },
    amountText,
    setAmountText,
    amount,
    amountInvalid: error === t("add.amountRequired"),
    currencyCode,
    account,
    category,
    categoryId,
    groups,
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
    shared: accounts.data?.shared ?? [],
    privateOwn: accounts.data?.privateOwn ?? [],
    error,
    busy: create.isPending || update.isPending,
    save: () => void save(),
  };
}
