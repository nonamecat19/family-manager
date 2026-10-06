import { fromWire } from "@fm/api";
import { InstallmentStatus, useFinanceSettings, useInstallments, type Installment } from "@fm/api/finance";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Figures, InstallmentEditForm, InstallmentForm, OptionList, PlanDetail, PlanRow, PlanSection } from "@fm/ui/finance";
import { EmptyState, ErrorText, Fab, GateMessage, Loading, Screen, ScreenHeader, ScrollBody, SettingsList, SettingsToggleRow, Sheet, Text } from "@fm/ui";

import { useI18n } from "@/components/i18n";
import { formatMoney } from "@/components/kit/money.ts";
import { installmentStatus, MONTH_PRESETS, ratioPaid, useInstallmentDetail, useNewInstallment } from "@/hooks/installments.ts";
import { useLoadError } from "@/hooks/loadError.ts";
import { accountSections } from "@/hooks/pickers.ts";

export default function InstallmentsScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const loadError = useLoadError();

  const [showClosed, setShowClosed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const settings = useFinanceSettings();
  const installments = useInstallments(showClosed);

  const currency = settings.data?.baseCurrencyCode || "UAH";
  const list = installments.data ?? [];
  const active = list.filter((each) => each.status === InstallmentStatus.ACTIVE);
  const closed = list.filter((each) => each.status !== InstallmentStatus.ACTIVE);
  const selected = list.find((each) => each.id === selectedId) ?? null;

  const inBase = active.filter((each) => (each.remaining?.currencyCode || currency) === currency);
  const monthlyTotal = inBase.reduce((sum, each) => sum + Number(each.monthly?.amountMinor ?? 0), 0);
  const remainingTotal = inBase.reduce((sum, each) => sum + Number(each.remaining?.amountMinor ?? 0), 0);
  const money = (minor: number) => ({ amountMinor: minor, currencyCode: currency });

  const draft = useNewInstallment(creating, currency, () => setCreating(false));
  const detail = useInstallmentDetail(selected, currency, () => setSelectedId(null));

  const rowProps = (inst: Installment, last: boolean) => ({
    title: inst.name,
    subtitle: installmentStatus(t, inst),
    icon: "credit-card",
    amount: formatMoney(fromWire(inst.remaining, currency)),
    note: t("installments.perMonth", { amount: formatMoney(fromWire(inst.monthly, currency)) }),
    progress: ratioPaid(inst),
    onPress: () => setSelectedId(inst.id),
    divider: !last,
  });

  const code = detail.code;

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("installments.title")} onBack={() => router.back()} backLabel={t("common.back")} />

        {installments.isPending ? (
          <Loading label={t("common.loadingEllipsis")} />
        ) : installments.isError ? (
          <GateMessage {...loadError(installments.error, () => void installments.refetch())} />
        ) : list.length === 0 && !showClosed ? (
          <EmptyState
            title={t("installments.emptyTitle")}
            body={t("installments.emptyBody")}
            action={{ label: t("installments.new"), onPress: () => setCreating(true) }}
          />
        ) : (
          <>
            {active.length > 0 ? (
              <Figures
                framed
                items={[
                  { label: t("installments.monthlyTotal"), value: formatMoney(money(monthlyTotal)) },
                  { label: t("installments.remainingTotal"), value: formatMoney(money(remainingTotal)) },
                ]}
              />
            ) : null}
            {active.length > 0 ? (
              <PlanSection title={t("installments.activeSection")}>{active.map((inst, index) => <PlanRow key={inst.id} {...rowProps(inst, index === active.length - 1)} />)}</PlanSection>
            ) : null}
            {showClosed && closed.length > 0 ? (
              <PlanSection title={t("installments.closedSection")}>{closed.map((inst, index) => <PlanRow key={inst.id} {...rowProps(inst, index === closed.length - 1)} />)}</PlanSection>
            ) : null}
            <SettingsList>
              <SettingsToggleRow label={t("installments.showClosed")} value={showClosed} onValueChange={setShowClosed} />
            </SettingsList>
            <Text variant="caption" tone="muted">
              {t("installments.hint")}
            </Text>
          </>
        )}
      </ScrollBody>

      <Fab label={t("installments.new")} onPress={() => setCreating(true)} />

      <Sheet visible={creating && !draft.picking} onClose={() => setCreating(false)} title={t("installments.new")} scroll>
        <InstallmentForm
          strings={{
            name: t("installments.name"),
            total: t("installments.total"),
            months: t("installments.months"),
            monthly: t("installments.monthly"),
            purchasedOn: t("installments.purchasedOn"),
            firstDueOn: t("installments.firstDueOn"),
            firstDueHint: t("installments.firstDueHint"),
            account: t("add.account"),
            save: t("common.save"),
          }}
          name={draft.name}
          onChangeName={draft.setName}
          total={draft.totalText}
          onChangeTotal={draft.setTotalText}
          currency={draft.code}
          months={draft.monthsText}
          onChangeMonths={draft.setMonthsText}
          presets={MONTH_PRESETS}
          monthly={draft.monthlyText}
          onChangeMonthly={draft.setMonthlyText}
          monthlyPlaceholder={draft.monthlyPlaceholder}
          purchasedOn={draft.purchasedOn}
          onChangePurchasedOn={draft.setPurchasedOn}
          firstDueOn={draft.firstDueOn}
          onChangeFirstDueOn={draft.setFirstDueOn}
          accountName={draft.account?.name}
          onPickAccount={() => draft.setPicking(true)}
          error={draft.error}
          busy={draft.busy}
          onSave={draft.save}
        />
      </Sheet>
      <Sheet visible={creating && draft.picking} onClose={() => draft.setPicking(false)} title={t("add.account")} scroll>
        <OptionList sections={accountSections(t, draft.shared, draft.privateOwn)} selectedId={draft.account?.id ?? ""} onSelect={draft.pickAccount} />
      </Sheet>

      <Sheet visible={selected !== null} onClose={() => setSelectedId(null)} title={selected?.name ?? ""} scroll>
        {selected ? (
          <PlanDetail
            figures={[
              { label: t("installments.paid"), value: formatMoney(fromWire(selected.paid, code)) },
              { label: t("installments.remaining"), value: formatMoney(fromWire(selected.remaining, code)) },
              { label: t("installments.totalShort"), value: formatMoney(fromWire(selected.total, code)) },
            ]}
            status={installmentStatus(t, selected)}
            action={
              selected.status === InstallmentStatus.ACTIVE
                ? {
                    label: t("installments.payExtra"),
                    onPress: () => {
                      setSelectedId(null);
                      router.push({ pathname: "/(app)/add", params: { categoryId: selected.categoryId } });
                    },
                  }
                : undefined
            }
            footer={[
              ...(selected.status === InstallmentStatus.ACTIVE ? [{ label: t("installments.cancel"), onPress: detail.cancelPlan }] : []),
              ...(selected.paymentsMade === 0 ? [{ label: t("common.delete"), onPress: detail.remove, tone: "danger" as const }] : []),
            ]}
            busy={detail.busy}
          >
            {selected.status === InstallmentStatus.ACTIVE ? (
              <InstallmentEditForm
                strings={{ name: t("installments.name"), monthly: t("installments.monthly"), nextDue: t("installments.nextDue"), save: t("common.save") }}
                name={detail.name}
                onChangeName={detail.setName}
                monthly={detail.monthlyText}
                onChangeMonthly={detail.setMonthlyText}
                nextDue={detail.nextDueOn}
                onChangeNextDue={detail.setNextDueOn}
                error={detail.error}
                busy={detail.busy}
                onSave={detail.save}
              />
            ) : detail.error ? (
              <ErrorText>{detail.error}</ErrorText>
            ) : null}
          </PlanDetail>
        ) : null}
      </Sheet>
    </Screen>
  );
}
