import { fromWire } from "@fm/api";
import { SubscriptionStatus, useFinanceSettings, useSubscriptions, type SubscriptionStatusView } from "@fm/api/finance";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Figures, OptionList, PlanDetail, PlanRow, PlanSection, SubscriptionForm } from "@fm/ui/finance";
import { EmptyState, ErrorText, Fab, GateMessage, Loading, Screen, ScreenHeader, ScrollBody, SettingsList, SettingsToggleRow, Sheet, Text } from "@fm/ui";

import { useI18n } from "@/i18n";
import { formatMoney } from "@/lib/money.ts";
import { useLoadError } from "@/hooks/loadError.ts";
import { accountSections } from "@/hooks/pickers.ts";
import { frequencyChoices, subscriptionStatus, useNewSubscription, useSubscriptionDetail } from "@/hooks/subscriptions.ts";

const END_PLACEHOLDER = "2026-12-31";

export default function SubscriptionsScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const loadError = useLoadError();

  const [showCancelled, setShowCancelled] = useState(false);
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const settings = useFinanceSettings();
  const subscriptions = useSubscriptions(showCancelled);

  const currency = settings.data?.baseCurrencyCode || "UAH";
  const list = subscriptions.data ?? [];
  const active = list.filter((each) => each.subscription?.status === SubscriptionStatus.ACTIVE);
  const cancelled = list.filter((each) => each.subscription?.status !== SubscriptionStatus.ACTIVE);
  const selected = list.find((each) => each.subscription?.id === selectedId) ?? null;
  const selectedSub = selected?.subscription;

  const inBase = active.filter((each) => (each.subscription?.amount?.currencyCode || currency) === currency);
  const monthlyTotal = inBase.reduce((sum, each) => sum + Number(each.monthlyApproximate?.amountMinor ?? 0), 0);
  const money = (minor: number) => ({ amountMinor: minor, currencyCode: currency });

  const draft = useNewSubscription(creating, currency, () => setCreating(false));
  const detail = useSubscriptionDetail(selected, currency, () => setSelectedId(null));
  const frequencies = frequencyChoices(t);

  const rowProps = (sub: SubscriptionStatusView, last: boolean) => ({
    title: sub.subscription?.name ?? "",
    subtitle: subscriptionStatus(t, sub),
    icon: "credit-card",
    amount: formatMoney(fromWire(sub.subscription?.amount, currency)),
    note: sub.monthlyApproximate ? t("subscriptions.monthlyApproximate", { amount: formatMoney(fromWire(sub.monthlyApproximate, currency)) }) : "",
    onPress: () => setSelectedId(sub.subscription?.id ?? null),
    divider: !last,
  });

  const fieldStrings = {
    name: t("subscriptions.name"),
    amount: t("subscriptions.amount"),
    frequency: t("subscriptions.frequency"),
    dayOfMonth: t("subscriptions.dayOfMonth"),
    nextDue: t("subscriptions.nextDue"),
    endOn: t("subscriptions.endOn"),
    autoPost: t("subscriptions.autoPost"),
    save: t("common.save"),
  };

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("subscriptions.title")} onBack={() => router.back()} backLabel={t("common.back")} />

        {subscriptions.isPending ? (
          <Loading label={t("common.loadingEllipsis")} />
        ) : subscriptions.isError ? (
          <GateMessage {...loadError(subscriptions.error, () => void subscriptions.refetch())} />
        ) : list.length === 0 && !showCancelled ? (
          <EmptyState
            title={t("subscriptions.emptyTitle")}
            body={t("subscriptions.emptyBody")}
            action={{ label: t("subscriptions.new"), onPress: () => setCreating(true) }}
          />
        ) : (
          <>
            {active.length > 0 ? <Figures framed items={[{ label: t("subscriptions.monthlyTotal"), value: formatMoney(money(monthlyTotal)) }]} /> : null}
            {active.length > 0 ? (
              <PlanSection title={t("subscriptions.activeSection")}>
                {active.map((sub, index) => (sub.subscription ? <PlanRow key={sub.subscription.id} {...rowProps(sub, index === active.length - 1)} /> : null))}
              </PlanSection>
            ) : null}
            {showCancelled && cancelled.length > 0 ? (
              <PlanSection title={t("subscriptions.cancelledSection")}>
                {cancelled.map((sub, index) => (sub.subscription ? <PlanRow key={sub.subscription.id} {...rowProps(sub, index === cancelled.length - 1)} /> : null))}
              </PlanSection>
            ) : null}
            <SettingsList>
              <SettingsToggleRow label={t("subscriptions.showCancelled")} value={showCancelled} onValueChange={setShowCancelled} />
            </SettingsList>
            <Text variant="caption" tone="muted">
              {t("subscriptions.hint")}
            </Text>
          </>
        )}
      </ScrollBody>

      <Fab label={t("subscriptions.new")} onPress={() => setCreating(true)} />

      <Sheet visible={creating && !draft.pickingAccount} onClose={() => setCreating(false)} title={t("subscriptions.new")} scroll>
        <SubscriptionForm
          strings={{
            ...fieldStrings,
            nMonths: t("subscriptions.nMonths", { count: draft.nMonths }),
            dayOfMonthHint: t("subscriptions.dayOfMonthHint"),
            autoPostHint: t("subscriptions.autoPostHint"),
            account: t("add.account"),
          }}
          name={draft.name}
          onChangeName={draft.setName}
          amount={draft.amountText}
          onChangeAmount={draft.setAmountText}
          currency={draft.code}
          frequencies={frequencies}
          frequency={draft.frequency}
          onFrequency={draft.setFrequency}
          showMonths={draft.frequency === "nmonth"}
          months={String(draft.nMonths)}
          onChangeMonths={draft.setMonthsText}
          dayOfMonth={String(draft.dayOfMonth)}
          onChangeDayOfMonth={draft.setDayText}
          nextDue={draft.nextDueOn}
          onChangeNextDue={draft.setNextDueOn}
          endOn={draft.endOn}
          onChangeEndOn={draft.setEndOn}
          endOnPlaceholder={END_PLACEHOLDER}
          autoPost={draft.autoPost}
          onAutoPost={draft.setAutoPost}
          accountName={draft.account?.name}
          onPickAccount={() => draft.setPickingAccount(true)}
          error={draft.error}
          busy={draft.busy}
          onSave={draft.save}
        />
      </Sheet>
      <Sheet visible={creating && draft.pickingAccount} onClose={() => draft.setPickingAccount(false)} title={t("add.account")} scroll>
        <OptionList sections={accountSections(t, draft.shared, draft.privateOwn)} selectedId={draft.account?.id ?? ""} onSelect={draft.pickAccount} />
      </Sheet>

      <Sheet visible={selectedSub != null} onClose={() => setSelectedId(null)} title={selectedSub?.name ?? ""} scroll>
        {selected && selectedSub ? (
          <PlanDetail
            figures={[
              {
                label: t("subscriptions.monthlyApproximate"),
                value: formatMoney(selected.monthlyApproximate ? fromWire(selected.monthlyApproximate, detail.code) : { amountMinor: 0, currencyCode: detail.code }),
              },
            ]}
            status={subscriptionStatus(t, selected)}
            action={selectedSub.status === SubscriptionStatus.ACTIVE ? { label: t("subscriptions.payNow"), onPress: detail.payNow, disabled: detail.busy } : undefined}
            footer={[
              ...(selectedSub.status === SubscriptionStatus.ACTIVE ? [{ label: t("subscriptions.cancel"), onPress: detail.cancelPlan }] : []),
              { label: t("common.delete"), onPress: detail.remove, tone: "danger" as const },
            ]}
            busy={detail.busy}
          >
            {selectedSub.status === SubscriptionStatus.ACTIVE ? (
              <SubscriptionForm
                strings={{ ...fieldStrings, nMonths: t("subscriptions.nMonths", { count: detail.nMonths }) }}
                name={detail.name}
                onChangeName={detail.setName}
                amount={detail.amountText}
                onChangeAmount={detail.setAmountText}
                currency={detail.code}
                frequencies={frequencies}
                frequency={detail.frequency}
                onFrequency={detail.setFrequency}
                showMonths={detail.frequency === "nmonth"}
                months={String(detail.nMonths)}
                onChangeMonths={detail.setMonthsText}
                dayOfMonth={String(detail.dayOfMonth)}
                onChangeDayOfMonth={detail.setDayText}
                nextDue={detail.nextDueOn}
                onChangeNextDue={detail.setNextDueOn}
                endOn={detail.endOn}
                onChangeEndOn={detail.setEndOn}
                endOnPlaceholder={END_PLACEHOLDER}
                autoPost={detail.autoPost}
                onAutoPost={detail.setAutoPost}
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
