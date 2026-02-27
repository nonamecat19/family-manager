import { minorUnits, toErrorText, type Money } from "@fm/api";
import { useRouter } from "expo-router";
import { useCallback } from "react";
import { AccountsPreview, BudgetsAndFamilyPreview, CategoryPreview, GalleryItem, MonthPreview, QuickAddPreview, RecentPreview } from "@fm/ui/finance";
import { Button, Loading, Screen, ScreenHeader, ScrollBody, Stack, Text } from "@fm/ui";

import { useI18n } from "@/components/i18n";
import { monthName } from "@/components/kit/format.ts";
import { formatCompact, formatMoney } from "@/components/kit/money.ts";
import { useWidgetPreviews } from "@/components/screens/widgets/data.ts";

const COMPACT_FROM = 10_000;

function widgetAmount(value: Money, compactFrom = 0): string {
  const units = Math.abs(value.amountMinor) / 10 ** minorUnits(value.currencyCode);
  return units >= compactFrom ? formatCompact(value) : formatMoney(value);
}

export default function WidgetsScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const monthLabel = useCallback((month: number) => monthName(month), [t]);
  const { previews, isPending, error, refetch } = useWidgetPreviews(monthLabel);

  const size = (cols: number, rows: number) => t("widgets.size", { cols, rows });

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("widgets.title")} onBack={() => router.back()} backLabel={t("common.back")} />
        <Text variant="small" tone="muted">
          {t("widgets.body")}
        </Text>

        {error ? (
          <Stack gap="md" paddingY="lg">
            <Text variant="small" tone="muted">
              {toErrorText(error, t("common.loadFailed"))}
            </Text>
            <Button title={t("common.tryAgain")} onPress={refetch} tone="quiet" />
          </Stack>
        ) : !previews ? (
          isPending ? (
            <Loading label={t("common.loadingEllipsis")} />
          ) : (
            <Text variant="small" tone="muted" align="center">
              {t("common.none")}
            </Text>
          )
        ) : (
          <>
            <GalleryItem title={t("widgets.quickAdd")} size={size(4, 2)}>
              <QuickAddPreview
                ownerLabel={t("widgets.templatesOf", { name: previews.quickAdd.ownerName || t("common.family") })}
                otherLabel={t("widgets.other")}
                templates={previews.quickAdd.templates.map((template) => ({
                  id: template.id,
                  label: template.label,
                  icon: template.icon,
                  amount: formatMoney(template.amount),
                }))}
              />
            </GalleryItem>

            <Stack direction="row" gap="md">
              <GalleryItem title={t("widgets.month")} size={size(2, 2)}>
                <MonthPreview
                  label={previews.month.label}
                  total={formatMoney(previews.month.total)}
                  slices={previews.month.slices}
                  overspentLabel={previews.month.overspentCount > 0 ? t("common.budgetCount", { count: previews.month.overspentCount }) : undefined}
                />
              </GalleryItem>
              <GalleryItem title={t("widgets.category")} size={size(2, 1)}>
                <CategoryPreview
                  emptyLabel={t("common.none")}
                  category={
                    previews.category
                      ? {
                          name: previews.category.name,
                          icon: previews.category.icon,
                          colorStep: previews.category.index,
                          amount: formatMoney(previews.category.amount),
                        }
                      : null
                  }
                />
              </GalleryItem>
            </Stack>

            <GalleryItem title={t("widgets.budgetsAndFamily")} size={size(4, 3)}>
              <BudgetsAndFamilyPreview
                emptyLabel={t("common.noBudget")}
                budgets={previews.budgetsAndFamily.budgets.map((budget) => ({
                  id: budget.id,
                  label: budget.label,
                  spent: budget.spent.amountMinor,
                  limit: budget.limit.amountMinor,
                  valueText: `${formatCompact(budget.spent)} / ${formatCompact(budget.limit, { hideSymbol: true })}`,
                }))}
                members={previews.budgetsAndFamily.members.map((member) => ({ id: member.id, name: member.name, amount: widgetAmount(member.spent) }))}
              />
            </GalleryItem>

            <GalleryItem title={t("widgets.recent")} size={size(4, 2)}>
              <RecentPreview
                emptyLabel={t("transactions.emptyTitle")}
                lines={previews.recent.map((line) => ({ id: line.id, label: line.label, amount: formatMoney(line.amount) }))}
              />
            </GalleryItem>

            <GalleryItem title={t("widgets.accounts")} size={size(4, 1)}>
              <AccountsPreview
                emptyLabel={t("accounts.emptyTitle")}
                accounts={previews.accounts.accounts.map((account) => ({
                  id: account.id,
                  name: account.name,
                  balance: widgetAmount(account.balance, COMPACT_FROM),
                  negative: account.balance.amountMinor < 0,
                }))}
              />
            </GalleryItem>
          </>
        )}
      </ScrollBody>
    </Screen>
  );
}
