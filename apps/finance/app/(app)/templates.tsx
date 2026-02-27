import { fromWire } from "@fm/api";
import { useDeleteTemplate, useFinanceSettings, useTemplates, type QuickTemplate } from "@fm/api/finance";
import { useRouter } from "expo-router";
import { useState } from "react";
import { OptionList, PlanRow, PlanSection, TemplateForm } from "@fm/ui/finance";
import { Button, EmptyState, Fab, GateMessage, iconOr, Loading, Screen, ScreenHeader, ScrollBody, Sheet, showAlert } from "@fm/ui";

import { useI18n } from "@/components/i18n";
import { formatMoney } from "@/components/kit/money.ts";
import { useLoadError } from "@/hooks/loadError.ts";
import { accountSections, categorySections } from "@/hooks/pickers.ts";
import { useTemplateForm } from "@/hooks/recurring.ts";

export default function TemplatesScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const loadError = useLoadError();

  const [editing, setEditing] = useState<QuickTemplate | null>(null);
  const [creating, setCreating] = useState(false);

  const templates = useTemplates();
  const settings = useFinanceSettings();
  const remove = useDeleteTemplate();

  const currency = settings.data?.baseCurrencyCode || "UAH";
  const list = templates.data ?? [];
  const open = creating || editing !== null;
  const close = () => {
    setCreating(false);
    setEditing(null);
  };
  const form = useTemplateForm(open, editing, currency, close);

  const confirmRemove = (template: QuickTemplate) => {
    showAlert(t("templates.deleteTitle"), t("templates.deleteBody", { label: template.label }), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("common.delete"), style: "destructive", onPress: () => remove.mutate(template.id) },
    ]);
  };

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("templates.title")} onBack={() => router.back()} backLabel={t("common.back")} />

        {templates.isPending ? (
          <Loading label={t("common.loadingEllipsis")} />
        ) : templates.isError ? (
          <GateMessage {...loadError(templates.error, () => void templates.refetch())} />
        ) : list.length === 0 ? (
          <EmptyState
            title={t("templates.emptyTitle")}
            body={t("templates.emptyBody")}
            action={{ label: t("templates.new"), onPress: () => setCreating(true) }}
          />
        ) : (
          <>
            <PlanSection title={t("templates.yours")}>
              {list.map((template, index) => (
                <PlanRow
                  key={template.id}
                  title={template.label}
                  subtitle={t("templates.used", { count: template.usageCount })}
                  icon={iconOr(template.icon, "lightning")}
                  amount={formatMoney(fromWire(template.amount, currency))}
                  onPress={() => setEditing(template)}
                  onLongPress={() => confirmRemove(template)}
                  chevron
                  divider={index < list.length - 1}
                />
              ))}
            </PlanSection>
            <Button title={t("templates.logFromAdd")} tone="quiet" onPress={() => router.push("/(app)/add")} />
          </>
        )}
      </ScrollBody>

      <Fab label={t("templates.new")} onPress={() => setCreating(true)} />

      <Sheet visible={open && form.picker === null} onClose={close} title={editing ? t("templates.editTitle") : t("templates.new")} scroll>
        <TemplateForm
          strings={{
            label: t("templates.label"),
            amount: t("add.amount"),
            account: t("add.account"),
            category: t("add.category"),
            save: t("common.save"),
            amountNote: t("templates.amountNote", { amount: form.amount ? formatMoney(form.amount) : "" }),
          }}
          label={form.label}
          onChangeLabel={form.setLabel}
          kinds={[
            { id: "expense", label: t("common.expenses") },
            { id: "income", label: t("common.income") },
          ]}
          kind={form.kind}
          onKind={form.setKind}
          amount={form.amountText}
          onChangeAmount={form.setAmountText}
          amountInvalid={form.amountInvalid}
          currency={form.currencyCode}
          accountName={form.account?.name}
          onPickAccount={() => form.setPicker("account")}
          categoryName={form.category?.name}
          onPickCategory={() => form.setPicker("category")}
          error={form.error}
          busy={form.busy}
          onSave={form.save}
        />
      </Sheet>
      <Sheet visible={open && form.picker === "account"} onClose={() => form.setPicker(null)} title={t("add.account")} scroll>
        <OptionList sections={accountSections(t, form.shared, form.privateOwn)} selectedId={form.account?.id ?? ""} onSelect={form.pickAccount} />
      </Sheet>
      <Sheet visible={open && form.picker === "category"} onClose={() => form.setPicker(null)} title={t("add.category")} scroll>
        <OptionList sections={categorySections(form.groups)} selectedId={form.categoryId} onSelect={form.pickCategory} />
      </Sheet>
    </Screen>
  );
}
