import { fromWire } from "@fm/api";
import {
  useDeleteRecurringPayment,
  useFinanceSettings,
  usePostRecurringOccurrence,
  useRecurringPayments,
  useSkipRecurringOccurrence,
  useUpdateRecurringPayment,
  type RecurringPayment,
  type RecurringPaymentStatus,
} from "@fm/api/finance";
import { useRouter } from "expo-router";
import { useState } from "react";
import { OptionList, PlanRow, PlanSection, RecurringForm } from "@fm/ui/finance";
import { EmptyState, Fab, GateMessage, Loading, Screen, ScreenHeader, ScrollBody, SettingsList, SettingsToggleRow, Sheet, Text, showAlert } from "@fm/ui";

import { useI18n } from "@/components/i18n";
import { shortDate } from "@/components/kit/format.ts";
import { formatMoney } from "@/components/kit/money.ts";
import { useLoadError } from "@/hooks/loadError.ts";
import { accountSections, categorySections } from "@/hooks/pickers.ts";
import { cadenceLabel, useNewRecurring } from "@/hooks/recurring.ts";

export default function RecurringScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const loadError = useLoadError();

  const [creating, setCreating] = useState(false);
  const [showInactive, setShowInactive] = useState(false);

  const payments = useRecurringPayments(showInactive);
  const settings = useFinanceSettings();

  const post = usePostRecurringOccurrence();
  const skip = useSkipRecurringOccurrence();
  const update = useUpdateRecurringPayment();
  const remove = useDeleteRecurringPayment();

  const currency = settings.data?.baseCurrencyCode || "UAH";
  const list = (payments.data ?? []).filter((status) => status.payment != null);
  const due = list.filter((status) => status.overdue);
  const upcoming = list.filter((status) => !status.overdue);
  const draft = useNewRecurring(currency, () => setCreating(false));

  const confirmRemove = (payment: RecurringPayment) => {
    showAlert(t("recurring.deleteTitle"), t("recurring.deleteBody", { name: payment.name }), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("common.delete"), style: "destructive", onPress: () => remove.mutate(payment.id) },
    ]);
  };

  const rowProps = (status: RecurringPaymentStatus, isDue: boolean, last: boolean) => {
    const payment = status.payment as RecurringPayment;
    return {
      title: payment.name,
      subtitle: cadenceLabel(t, payment),
      icon: "arrows-clockwise",
      amount: formatMoney(fromWire(payment.amount, currency)),
      note: isDue ? t("recurring.dueNow") : t("recurring.dueOn", { date: shortDate(status.nextDueOn) }),
      onLongPress: () => confirmRemove(payment),
      onPress: () => update.mutate({ recurringId: payment.id, active: !payment.active }),
      divider: !last,
    };
  };

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("recurring.title")} onBack={() => router.back()} backLabel={t("common.back")} />

        {payments.isPending ? (
          <Loading label={t("common.loadingEllipsis")} />
        ) : payments.isError ? (
          <GateMessage {...loadError(payments.error, () => void payments.refetch())} />
        ) : list.length === 0 ? (
          <EmptyState
            title={t("recurring.emptyTitle")}
            body={t("recurring.emptyBody")}
            action={{ label: t("recurring.new"), onPress: () => setCreating(true) }}
          />
        ) : (
          <>
            {due.length > 0 ? (
              <PlanSection title={t("recurring.dueSection")}>
                {due.map((status, index) => (
                  <PlanRow
                    key={status.payment?.id ?? index}
                    {...rowProps(status, true, index === due.length - 1)}
                    actions={[
                      { label: t("recurring.post"), onPress: () => post.mutate({ recurringId: status.payment?.id ?? "", dueOn: status.nextDueOn }) },
                      { label: t("recurring.skip"), onPress: () => skip.mutate({ recurringId: status.payment?.id ?? "", dueOn: status.nextDueOn }) },
                    ]}
                  />
                ))}
              </PlanSection>
            ) : null}
            {upcoming.length > 0 ? (
              <PlanSection title={t("recurring.upcomingSection")}>
                {upcoming.map((status, index) => (
                  <PlanRow key={status.payment?.id ?? index} {...rowProps(status, false, index === upcoming.length - 1)} />
                ))}
              </PlanSection>
            ) : null}
            <SettingsList>
              <SettingsToggleRow label={t("recurring.showInactive")} value={showInactive} onValueChange={setShowInactive} />
            </SettingsList>
            <Text variant="caption" tone="muted">
              {t("recurring.tapHint")}
            </Text>
          </>
        )}
      </ScrollBody>

      <Fab label={t("recurring.new")} onPress={() => setCreating(true)} />

      <Sheet visible={creating && draft.picker === null} onClose={() => setCreating(false)} title={t("recurring.new")} scroll>
        <RecurringForm
          strings={{
            name: t("recurring.name"),
            amount: t("add.amount"),
            nextDue: t("recurring.nextDue"),
            account: t("add.account"),
            category: t("add.category"),
            autoPost: t("recurring.autoPost"),
            autoPostHint: t("recurring.autoPostHint"),
            save: t("common.save"),
          }}
          name={draft.name}
          onChangeName={draft.setName}
          amount={draft.amountText}
          onChangeAmount={draft.setAmountText}
          amountInvalid={draft.amountInvalid}
          currency={draft.currencyCode}
          units={[
            { id: "week", label: t("recurring.unitWeek") },
            { id: "month", label: t("recurring.unitMonth") },
            { id: "year", label: t("recurring.unitYear") },
          ]}
          unit={draft.unit}
          onUnit={draft.setUnit}
          nextDue={draft.nextDueOn}
          onChangeNextDue={draft.setNextDueOn}
          nextDuePlaceholder="2026-09-05"
          accountName={draft.account?.name}
          onPickAccount={() => draft.setPicker("account")}
          categoryName={draft.category?.name}
          onPickCategory={() => draft.setPicker("category")}
          autoPost={draft.autoPost}
          onAutoPost={draft.setAutoPost}
          error={draft.error}
          busy={draft.busy}
          onSave={draft.save}
        />
      </Sheet>
      <Sheet visible={creating && draft.picker === "account"} onClose={() => draft.setPicker(null)} title={t("add.account")} scroll>
        <OptionList sections={accountSections(t, draft.shared, draft.privateOwn)} selectedId={draft.account?.id ?? ""} onSelect={draft.pickAccount} />
      </Sheet>
      <Sheet visible={creating && draft.picker === "category"} onClose={() => draft.setPicker(null)} title={t("add.category")} scroll>
        <OptionList sections={categorySections(draft.groups)} selectedId={draft.categoryId} onSelect={draft.pickCategory} />
      </Sheet>
    </Screen>
  );
}
