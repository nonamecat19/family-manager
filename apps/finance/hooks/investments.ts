import { fromWire, parseAmount, toErrorText } from "@fm/api";
import {
  InvestmentKind,
  useCreateInvestment,
  useDeleteInvestment,
  useSetInvestmentValue,
  useUpdateInvestment,
  type Investment,
} from "@fm/api/finance";
import { showAlert } from "@fm/ui";
import { useEffect, useState } from "react";

import { useI18n, type TranslationKey } from "@/components/i18n";
import type { Translate } from "@/components/kit/format.ts";
import { amountInput } from "@/components/kit/money.ts";

export const INVESTMENT_KINDS: readonly { kind: InvestmentKind; icon: string; key: TranslationKey }[] = [
  { kind: InvestmentKind.DEPOSIT, icon: "piggy-bank", key: "investments.kindDeposit" },
  { kind: InvestmentKind.STOCKS, icon: "trend-up", key: "investments.kindStocks" },
  { kind: InvestmentKind.BONDS, icon: "chart-bar", key: "investments.kindBonds" },
  { kind: InvestmentKind.CRYPTO, icon: "currency-btc", key: "investments.kindCrypto" },
  { kind: InvestmentKind.REAL_ESTATE, icon: "house-line", key: "investments.kindRealEstate" },
  { kind: InvestmentKind.OTHER, icon: "chart-donut", key: "investments.kindOther" },
];

export function kindMeta(kind: InvestmentKind) {
  return INVESTMENT_KINDS.find((each) => each.kind === kind) ?? INVESTMENT_KINDS[INVESTMENT_KINDS.length - 1]!;
}

export function kindLabel(t: Translate, kind: InvestmentKind): string {
  return t(kindMeta(kind).key);
}

export function kindChoices(t: Translate) {
  return INVESTMENT_KINDS.map((each) => ({ id: String(each.kind), label: t(each.key) }));
}

export function useNewInvestment(visible: boolean, onClose: () => void) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<InvestmentKind>(InvestmentKind.STOCKS);
  const [error, setError] = useState<string | null>(null);
  const create = useCreateInvestment();

  useEffect(() => {
    if (!visible) return;
    setName("");
    setKind(InvestmentKind.STOCKS);
    setError(null);
  }, [visible]);

  const save = async () => {
    setError(null);
    if (name.trim() === "") {
      setError(t("investments.nameRequired"));
      return;
    }
    try {
      await create.mutateAsync({ name: name.trim(), kind });
      onClose();
    } catch (e) {
      setError(toErrorText(e, t("investments.saveError")));
    }
  };

  return { name, setName, kind: String(kind), setKind: (id: string) => setKind(Number(id) as InvestmentKind), error, busy: create.isPending, save: () => void save() };
}

export function useInvestmentDetail(investment: Investment | null, currency: string, onClose: () => void) {
  const { t } = useI18n();
  const [valueText, setValueText] = useState("");
  const [name, setName] = useState("");
  const [kind, setKind] = useState<InvestmentKind>(InvestmentKind.OTHER);
  const [error, setError] = useState<string | null>(null);

  const setValue = useSetInvestmentValue();
  const update = useUpdateInvestment();
  const remove = useDeleteInvestment();

  const code = investment?.currentValue?.currencyCode || currency;

  useEffect(() => {
    if (!investment) return;
    setValueText(amountInput(fromWire(investment.currentValue, code)));
    setName(investment.name);
    setKind(investment.kind);
    setError(null);
  }, [investment, code]);

  const busy = setValue.isPending || update.isPending || remove.isPending;
  const fail = (e: unknown) => setError(toErrorText(e, t("investments.saveError")));

  const save = async () => {
    if (!investment) return;
    setError(null);
    const value = parseAmount(valueText, code);
    if (!value) {
      setError(t("add.amountRequired"));
      return;
    }
    if (name.trim() === "") {
      setError(t("investments.nameRequired"));
      return;
    }
    try {
      if (name.trim() !== investment.name || kind !== investment.kind) {
        await update.mutateAsync({ investmentId: investment.id, name: name.trim(), kind });
      }
      if (value.amountMinor !== Number(investment.currentValue?.amountMinor ?? 0) || !investment.valueUpdatedOn) {
        await setValue.mutateAsync({ investmentId: investment.id, value });
      }
      onClose();
    } catch (e) {
      fail(e);
    }
  };

  return {
    valueText,
    setValueText,
    name,
    setName,
    kind: String(kind),
    setKind: (id: string) => setKind(Number(id) as InvestmentKind),
    code,
    error,
    busy,
    save: () => void save(),
    toggleArchived: () => {
      if (!investment) return;
      update.mutate({ investmentId: investment.id, archived: !investment.archived }, { onSuccess: onClose, onError: fail });
    },
    confirmDelete: () => {
      if (!investment) return;
      showAlert(t("investments.deleteTitle"), t("investments.deleteBody", { name: investment.name }), [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("common.delete"), style: "destructive", onPress: () => remove.mutate(investment.id, { onSuccess: onClose, onError: fail }) },
      ]);
    },
  };
}
