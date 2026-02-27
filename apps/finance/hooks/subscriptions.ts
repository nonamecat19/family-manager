import { fromWire, isISODate, parseAmount, toErrorText, toISODate } from "@fm/api";
import {
  RecurrenceUnit,
  SubscriptionStatus,
  TransactionType,
  useAccounts,
  useCancelSubscription,
  useCreateSubscription,
  useDeleteSubscription,
  usePostSubscriptionOccurrence,
  useUpdateSubscription,
  type SubscriptionStatusView,
} from "@fm/api/finance";
import { showAlert } from "@fm/ui";
import { useEffect, useMemo, useState } from "react";

import { useI18n } from "@/components/i18n";
import { shortDate, type Translate } from "@/components/kit/format.ts";
import { amountInput } from "@/components/kit/money.ts";
import { addMonthsISO } from "@/hooks/installments.ts";

type Frequency = "week" | "month" | "nmonth" | "year";

export const FREQUENCY_PRESETS = [
  { value: "week", label: "recurring.unitWeek", interval: 1 },
  { value: "month", label: "recurring.unitMonth", interval: 1 },
  { value: "nmonth", label: "subscriptions.frequencyNMonthly", interval: 3 },
  { value: "year", label: "recurring.unitYear", interval: 1 },
] as const;

export function frequencyChoices(t: Translate) {
  return FREQUENCY_PRESETS.map((preset) => ({ id: preset.value, label: t(preset.label) }));
}

export function subscriptionStatus(t: Translate, sub: SubscriptionStatusView): string {
  const subscription = sub.subscription;
  if (!subscription) return "";
  if (subscription.status === SubscriptionStatus.CANCELLED) return t("subscriptions.cancelled");
  return t("subscriptions.dueOn", { date: shortDate(sub.nextDueOn) });
}

function cadenceOf(frequency: Frequency, nMonths: number): { unit: RecurrenceUnit; interval: number } {
  if (frequency === "week") return { unit: RecurrenceUnit.WEEK, interval: 1 };
  if (frequency === "year") return { unit: RecurrenceUnit.YEAR, interval: 1 };
  if (frequency === "nmonth") return { unit: RecurrenceUnit.MONTH, interval: nMonths };
  return { unit: RecurrenceUnit.MONTH, interval: 1 };
}

function useFrequencyFields() {
  const [frequency, setFrequencyRaw] = useState<Frequency>("month");
  const [nMonths, setNMonths] = useState(3);
  const [dayOfMonth, setDayOfMonth] = useState(1);
  const setFrequency = (id: string) => {
    setFrequencyRaw(id as Frequency);
    if (id === "nmonth") setNMonths(FREQUENCY_PRESETS[2].interval);
  };
  return {
    frequency,
    setFrequencyRaw,
    setFrequency,
    nMonths,
    setNMonths,
    setMonthsText: (v: string) => setNMonths(Math.max(1, Math.min(12, parseInt(v, 10) || 1))),
    dayOfMonth,
    setDayOfMonth,
    setDayText: (v: string) => setDayOfMonth(Math.max(1, Math.min(31, parseInt(v, 10) || 1))),
  };
}

export function useNewSubscription(visible: boolean, currency: string, onClose: () => void) {
  const { t } = useI18n();
  const today = useMemo(() => toISODate(new Date()), []);
  const [name, setName] = useState("");
  const [amountText, setAmountText] = useState("");
  const freq = useFrequencyFields();
  const [nextDueOn, setNextDueOn] = useState(() => addMonthsISO(today, 1));
  const [endOn, setEndOn] = useState("");
  const [autoPost, setAutoPost] = useState(false);
  const [pickingAccount, setPickingAccount] = useState(false);
  const [accountId, setAccountId] = useState("");
  const [error, setError] = useState<string | null>(null);

  const accounts = useAccounts();
  const create = useCreateSubscription();
  const { setFrequencyRaw, setNMonths, setDayOfMonth } = freq;

  useEffect(() => {
    if (!visible) return;
    setName("");
    setAmountText("");
    setFrequencyRaw("month");
    setNMonths(3);
    setDayOfMonth(1);
    setNextDueOn(addMonthsISO(today, 1));
    setEndOn("");
    setAutoPost(false);
    setAccountId("");
    setError(null);
  }, [visible, today, setFrequencyRaw, setNMonths, setDayOfMonth]);

  const selectable = useMemo(
    () => [...(accounts.data?.shared ?? []), ...(accounts.data?.privateOwn ?? [])].filter((a) => !a.archived),
    [accounts.data],
  );
  const account = selectable.find((each) => each.id === accountId) ?? selectable[0];
  const code = account?.currencyCode || currency;
  const amount = parseAmount(amountText, code);

  const save = async () => {
    setError(null);
    if (name.trim() === "") {
      setError(t("subscriptions.nameRequired"));
      return;
    }
    if (!amount || amount.amountMinor === 0) {
      setError(t("subscriptions.amountRequired"));
      return;
    }
    if (!isISODate(nextDueOn)) {
      setError(t("subscriptions.nextDueInvalid"));
      return;
    }
    if (!account) {
      setError(t("add.accountRequired"));
      return;
    }
    try {
      const { unit, interval } = cadenceOf(freq.frequency, freq.nMonths);
      await create.mutateAsync({
        name: name.trim(),
        amount,
        type: TransactionType.EXPENSE,
        categoryId: "",
        accountId: account.id,
        cadence: { interval, unit, dayOfMonth: freq.dayOfMonth },
        dayOfMonth: freq.dayOfMonth,
        nextDueOn,
        endOn: endOn || undefined,
        autoPost,
      });
      onClose();
    } catch (e) {
      setError(toErrorText(e, t("subscriptions.saveError")));
    }
  };

  return {
    name,
    setName,
    amountText,
    setAmountText,
    ...freq,
    nextDueOn,
    setNextDueOn,
    endOn,
    setEndOn,
    autoPost,
    setAutoPost,
    code,
    account,
    pickingAccount,
    setPickingAccount,
    pickAccount: (id: string) => {
      setAccountId(id);
      setPickingAccount(false);
    },
    shared: accounts.data?.shared ?? [],
    privateOwn: accounts.data?.privateOwn ?? [],
    error,
    busy: create.isPending,
    save: () => void save(),
  };
}

export function useSubscriptionDetail(subscription: SubscriptionStatusView | null, currency: string, onClose: () => void) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [amountText, setAmountText] = useState("");
  const freq = useFrequencyFields();
  const [nextDueOn, setNextDueOn] = useState("");
  const [endOn, setEndOn] = useState("");
  const [autoPost, setAutoPost] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = useUpdateSubscription();
  const post = usePostSubscriptionOccurrence();
  const cancel = useCancelSubscription();
  const remove = useDeleteSubscription();

  const sub = subscription?.subscription;
  const code = sub?.amount?.currencyCode || currency;
  const { setFrequencyRaw, setNMonths, setDayOfMonth } = freq;

  useEffect(() => {
    if (!sub) return;
    setName(sub.name);
    setAmountText(amountInput(fromWire(sub.amount, code)));
    const cadence = sub.cadence;
    if (cadence) {
      if (cadence.unit === RecurrenceUnit.WEEK) {
        setFrequencyRaw("week");
      } else if (cadence.unit === RecurrenceUnit.YEAR) {
        setFrequencyRaw("year");
      } else if (cadence.unit === RecurrenceUnit.MONTH && cadence.interval > 1) {
        setFrequencyRaw("nmonth");
        setNMonths(cadence.interval);
      } else {
        setFrequencyRaw("month");
      }
    }
    setDayOfMonth(sub.dayOfMonth || 1);
    setNextDueOn(sub.nextDueOn || "");
    setEndOn(sub.endOn || "");
    setAutoPost(sub.autoPost || false);
    setError(null);
  }, [sub, code, setFrequencyRaw, setNMonths, setDayOfMonth]);

  const busy = update.isPending || post.isPending || cancel.isPending || remove.isPending;
  const fail = (e: unknown) => setError(toErrorText(e, t("subscriptions.saveError")));

  const save = async () => {
    if (!sub) return;
    setError(null);
    if (name.trim() === "") {
      setError(t("subscriptions.nameRequired"));
      return;
    }
    const amount = parseAmount(amountText, code);
    if (!amount || amount.amountMinor === 0) {
      setError(t("subscriptions.amountRequired"));
      return;
    }
    if (!isISODate(nextDueOn)) {
      setError(t("subscriptions.nextDueInvalid"));
      return;
    }
    try {
      const { unit, interval } = cadenceOf(freq.frequency, freq.nMonths);
      await update.mutateAsync({
        subscriptionId: sub.id,
        name: name.trim() !== sub.name ? name.trim() : undefined,
        amount: amount.amountMinor !== Number(sub.amount?.amountMinor ?? 0) ? amount : undefined,
        cadence: { interval, unit, dayOfMonth: freq.dayOfMonth },
        dayOfMonth: freq.dayOfMonth !== sub.dayOfMonth ? freq.dayOfMonth : undefined,
        nextDueOn: nextDueOn !== sub.nextDueOn ? nextDueOn : undefined,
        endOn: endOn !== (sub.endOn || "") ? endOn || undefined : undefined,
        autoPost: autoPost !== sub.autoPost ? autoPost : undefined,
        active: sub.active,
      });
      onClose();
    } catch (e) {
      fail(e);
    }
  };

  const confirm = (title: string, body: string, action: () => void) =>
    showAlert(title, body, [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("common.confirm"), style: "destructive", onPress: action },
    ]);

  return {
    name,
    setName,
    amountText,
    setAmountText,
    ...freq,
    nextDueOn,
    setNextDueOn,
    endOn,
    setEndOn,
    autoPost,
    setAutoPost,
    code,
    error,
    busy,
    save: () => void save(),
    payNow: () => {
      if (!sub) return;
      post.mutate({ subscriptionId: sub.id, dueOn: sub.nextDueOn }, { onSuccess: onClose, onError: fail });
    },
    cancelPlan: () => {
      if (!sub) return;
      confirm(t("subscriptions.cancelTitle"), t("subscriptions.cancelBody", { name: sub.name }), () => cancel.mutate(sub.id, { onSuccess: onClose, onError: fail }));
    },
    remove: () => {
      if (!sub) return;
      confirm(t("subscriptions.deleteTitle"), t("subscriptions.deleteBody", { name: sub.name }), () => remove.mutate(sub.id, { onSuccess: onClose, onError: fail }));
    },
  };
}
