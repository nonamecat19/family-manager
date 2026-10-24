import { WidgetType } from "@fm/api/finance";
import { declareWidgets, type WidgetSet } from "@fm/widgets";

import config from "./widgets.json";

export const financeWidgets = declareWidgets(config as WidgetSet);

export const financeWidgetIds = financeWidgets.widgets.map((widget) => widget.id);

const WIDGET_TYPES: Record<string, WidgetType> = {
  quickAdd: WidgetType.QUICK_ADD,
  month: WidgetType.MONTH,
  category: WidgetType.CATEGORY,
  budgetsAndFamily: WidgetType.BUDGETS_AND_FAMILY,
  recentTransactions: WidgetType.RECENT_TRANSACTIONS,
  accounts: WidgetType.ACCOUNTS,
};

export function widgetTypeFor(widgetId: string): WidgetType | null {
  const widget = financeWidgets.widgets.find((w) => w.id === widgetId);
  return widget ? (WIDGET_TYPES[widget.kind] ?? null) : null;
}
