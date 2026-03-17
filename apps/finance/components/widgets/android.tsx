import { minorUnits, type Money } from "@fm/api";
import { buildTile, readSnapshot, widgetRoute, type SnapshotJson, type TileButton, type TileContent } from "@fm/widgets";
import { Tile } from "@fm/widgets/android";
import type { WidgetInfo } from "react-native-android-widget";

import { formatMoney } from "../kit/money.ts";
import { financeWidgets } from "./declarations.ts";
import type { FinanceTileData } from "./snapshot.ts";
import { widgetTranslator, type WidgetTranslate } from "./strings.ts";

export const LOG_TEMPLATE_ACTION = "FM_LOG_TEMPLATE";

const TITLES = {
  FinanceQuickAdd: "widgets.quickAdd",
  FinanceMonth: "widgets.month",
  FinanceCategory: "widgets.category",
  FinanceBudgets: "widgets.budgetsAndFamily",
  FinanceRecent: "widgets.recent",
  FinanceAccounts: "widgets.accounts",
} as const;

function amount(value: Money): string {
  return formatMoney(value, { decimals: minorUnits(value.currencyCode) > 0 });
}

function content(data: FinanceTileData, t: WidgetTranslate): TileContent | null {
  switch (data.kind) {
    case "quickAdd":
      return {
        rows: data.templates.map((template) => ({
          key: template.id,
          title: template.label,
          detail: amount(template.amount),
          button: {
            label: t("homeWidgets.logTemplate"),
            action: LOG_TEMPLATE_ACTION,
            data: { templateId: template.id },
          },
        })),
      };
    case "month":
      return {
        heading: amount(data.periodTotal),
        rows: [
          {
            key: "budgets",
            title: data.label,
            detail: data.budgetCount > 0 ? `${data.budgetsWithinLimit}/${data.budgetCount}` : undefined,
          },
        ],
      };
    case "category":
      return {
        heading: amount(data.amount),
        rows: [
          {
            key: data.categoryId,
            title: data.name,
            detail: data.budget ? `${amount(data.budget.spent)} / ${amount(data.budget.limit)}` : undefined,
          },
        ],
      };
    case "budgetsAndFamily":
      return {
        heading: amount(data.periodTotal),
        rows: data.members.map((member) => ({
          key: member.userId,
          title: member.displayName,
          detail: amount(member.spent),
        })),
      };
    case "recentTransactions":
      return {
        rows: data.transactions.map((transaction) => ({
          key: transaction.id,
          title: transaction.merchant || transaction.occurredOn,
          detail: `${amount(transaction.amount)} · ${transaction.occurredOn}`,
        })),
      };
    case "accounts":
      return {
        heading: amount(data.sharedBalance),
        rows: data.accounts.map((account) => ({
          key: account.id,
          title: account.name,
          detail: amount(account.balance),
        })),
      };
    default:
      return null;
  }
}

export async function renderFinanceWidget(widgetId: string, info: WidgetInfo) {
  const t = await widgetTranslator();
  const uri = widgetRoute(financeWidgets, widgetId) ?? `${financeWidgets.scheme}://`;
  const buttons: TileButton[] =
    widgetId === "FinanceQuickAdd"
      ? [{ label: t("homeWidgets.customAmount"), uri: `${financeWidgets.scheme}://add` }]
      : [];
  const title = TITLES[widgetId as keyof typeof TITLES];
  const model = buildTile({
    title: title ? t(title) : widgetId,
    uri,
    snapshot: readSnapshot(widgetId),
    labels: {
      signIn: t("homeWidgets.signInTitle"),
      errorTitle: t("homeWidgets.errorTitle"),
      retry: t("homeWidgets.retry"),
      emptyTitle: t("homeWidgets.emptyTitle"),
      emptyBody: t("homeWidgets.emptyBody"),
      updatedAt: (time) => t("homeWidgets.updatedAt", { time }),
    },
    buttons,
    content: (data: SnapshotJson) => content(data as unknown as FinanceTileData, t),
  });
  return <Tile model={model} height={info.height} />;
}
