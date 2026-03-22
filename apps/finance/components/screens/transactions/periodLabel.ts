import type { DateRange, PeriodInput } from "@fm/api";

import { dayHeading, dayMonth, monthTitle, parseISO, type Translate } from "@/components/kit";

export function periodLabel(t: Translate, period: PeriodInput, window: DateRange): string {
  switch (period.granularity) {
    case "day":
      return dayHeading(t, window.from);
    case "month": {
      const { year, month } = parseISO(window.from);
      return monthTitle(year, month);
    }
    case "year":
      return `${parseISO(window.from).year}`;
    default:
      return rangeLabel(window);
  }
}

function rangeLabel(window: DateRange): string {
  const from = parseISO(window.from);
  const to = parseISO(window.to);
  const toLabel = dayMonth(window.to);
  if (from.month === to.month && from.year === to.year) return `${from.day} – ${toLabel}`;
  return `${dayMonth(window.from)} – ${toLabel}`;
}
