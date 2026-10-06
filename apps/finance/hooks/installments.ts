import { fromWire, isISODate, parseAmount, toErrorText, toISODate } from "@fm/api";
import {
  InstallmentStatus,
  useAccounts,
  useCancelInstallment,
  useCreateInstallment,
  useDeleteInstallment,
  useUpdateInstallment,
  type Installment,
} from "@fm/api/finance";
import { showAlert } from "@fm/ui";
import { useEffect, useMemo, useState } from "react";

import { useI18n } from "@/components/i18n";
import { shortDate, type Translate } from "@/components/kit/format.ts";
import { amountInput } from "@/components/kit/money.ts";

export const MONTH_PRESETS = [3, 4, 6, 10, 12, 24] as const;

export function addMonthsISO(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const last = new Date(y, m - 1 + months + 1, 0).getDate();
  return toISODate(new Date(y, m - 1 + months, Math.min(d, last)));
}

export function installmentStatus(t: Translate, inst: Installment): string {
  const progress = t("installments.progress", { made: inst.paymentsMade, months: inst.months });
  if (inst.status === InstallmentStatus.PAID_OFF) return `${progress} · ${t("installments.paidOff")}`;
  if (inst.status === InstallmentStatus.CANCELLED) return `${progress} · ${t("installments.cancelled")}`;
  return `${progress} · ${t("installments.nextOn", { date: shortDate(inst.nextDueOn) })}`;
}

export function ratioPaid(inst: Installment): number {
  const total = Number(inst.total?.amountMinor ?? 0);
  return total > 0 ? Math.min(1, Number(inst.paid?.amountMinor ?? 0) / total) : 0;
}

export function useNewInstallment(visible: boolean, currency: string, onClose: () => void) {
  const { t } = useI18n();
  const today = useMemo(() => toISODate(new Date()), []);

  const [name, setName] = useState("");
  const [totalText, setTotalText] = useState("");
  const [monthsText, setMonthsText] = useState("12");
  const [monthlyText, setMonthlyText] = useState("");
  const [purchasedOn, setPurchasedOn] = useState(today);
  const [firstDueOn, setFirstDueOn] = useState(() => addMonthsISO(today, 1));
  const [accountId, setAccountId] = useState("");
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accounts = useAccounts();
  const create = useCreateInstallment();

  useEffect(() => {
    if (!visible) return;
    setName("");
    setTotalText("");
    setMonthsText("12");
    setMonthlyText("");
    setPurchasedOn(today);
    setFirstDueOn(addMonthsISO(today, 1));
    setError(null);
  }, [visible, today]);

  const selectable = useMemo(
    () => [...(accounts.data?.shared ?? []), ...(accounts.data?.privateOwn ?? [])].filter((a) => !a.archived),
    [accounts.data],
  );
  const account = selectable.find((a) => a.id === accountId) ?? selectable[0];
  const code = account?.currencyCode || currency;
  const total = parseAmount(totalText, code);
  const months = Number.parseInt(monthsText, 10);
  const validMonths = Number.isFinite(months) && months >= 1 && months <= 120;
  const suggested = total && validMonths ? { amountMinor: Math.ceil(total.amountMinor / months), currencyCode: code } : null;
  const monthly = monthlyText.trim() === "" ? suggested : parseAmount(monthlyText, code);

  const save = async () => {
    setError(null);
    if (name.trim() === "") {
      setError(t("installments.nameRequired"));
      return;
    }
    if (!total || total.amountMinor === 0) {
      setError(t("add.amountRequired"));
      return;
    }
    if (!validMonths) {
      setError(t("installments.monthsInvalid"));
      return;
    }
    if (!monthly || monthly.amountMinor === 0) {
      setError(t("installments.monthlyInvalid"));
      return;
    }
    if (!isISODate(purchasedOn) || !isISODate(firstDueOn)) {
      setError(t("recurring.nextDueInvalid"));
      return;
    }
    if (!account) {
      setError(t("add.accountRequired"));
      return;
    }
    try {
      await create.mutateAsync({
        name: name.trim(),
        total,
        months,
        monthly: monthlyText.trim() === "" ? undefined : monthly,
        accountId: account.id,
        purchasedOn,
        firstDueOn,
      });
      onClose();
    } catch (e) {
      setError(toErrorText(e, t("installments.saveError")));
    }
  };

  return {
    name,
    setName,
    totalText,
    setTotalText,
    monthsText,
    setMonthsText,
    monthlyText,
    setMonthlyText,
    monthlyPlaceholder: suggested ? amountInput(suggested) : "0",
    purchasedOn,
    setPurchasedOn,
    firstDueOn,
    setFirstDueOn,
    code,
    account,
    picking,
    setPicking,
    pickAccount: (id: string) => {
      setAccountId(id);
      setPicking(false);
    },
    shared: accounts.data?.shared ?? [],
    privateOwn: accounts.data?.privateOwn ?? [],
    error,
    busy: create.isPending,
    save: () => void save(),
  };
}

export function useInstallmentDetail(installment: Installment | null, currency: string, onClose: () => void) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [monthlyText, setMonthlyText] = useState("");
  const [nextDueOn, setNextDueOn] = useState("");
  const [error, setError] = useState<string | null>(null);

  const update = useUpdateInstallment();
  const cancel = useCancelInstallment();
  const remove = useDeleteInstallment();

  const code = installment?.total?.currencyCode || currency;

  useEffect(() => {
    if (!installment) return;
    setName(installment.name);
    setMonthlyText(amountInput(fromWire(installment.monthly, code)));
    setNextDueOn(installment.nextDueOn);
    setError(null);
  }, [installment, code]);

  const busy = update.isPending || cancel.isPending || remove.isPending;
  const fail = (e: unknown) => setError(toErrorText(e, t("installments.saveError")));

  const save = async () => {
    if (!installment) return;
    setError(null);
    const monthly = parseAmount(monthlyText, code);
    if (!monthly || monthly.amountMinor === 0) {
      setError(t("installments.monthlyInvalid"));
      return;
    }
    if (!isISODate(nextDueOn)) {
      setError(t("recurring.nextDueInvalid"));
      return;
    }
    if (name.trim() === "") {
      setError(t("installments.nameRequired"));
      return;
    }
    try {
      await update.mutateAsync({
        installmentId: installment.id,
        name: name.trim() !== installment.name ? name.trim() : undefined,
        monthly: monthly.amountMinor !== Number(installment.monthly?.amountMinor ?? 0) ? monthly : undefined,
        nextDueOn: nextDueOn !== installment.nextDueOn ? nextDueOn : undefined,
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
    monthlyText,
    setMonthlyText,
    nextDueOn,
    setNextDueOn,
    code,
    error,
    busy,
    save: () => void save(),
    cancelPlan: () => {
      if (!installment) return;
      confirm(t("installments.cancelTitle"), t("installments.cancelBody", { name: installment.name }), () =>
        cancel.mutate(installment.id, { onSuccess: onClose, onError: fail }),
      );
    },
    remove: () => {
      if (!installment) return;
      confirm(t("installments.deleteTitle"), t("installments.deleteBody", { name: installment.name }), () =>
        remove.mutate(installment.id, { onSuccess: onClose, onError: fail }),
      );
    },
  };
}
