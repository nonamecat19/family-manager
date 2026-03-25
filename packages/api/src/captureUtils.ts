import type { Suggestion, Money } from "@fm/sdk/capture/v1/capture_pb";
import type { Account } from "@fm/sdk/finance/v1/finance_pb";

function calendarDay(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = Number(parts.find((part) => part.type === "year")!.value);
  const month = Number(parts.find((part) => part.type === "month")!.value);
  const day = Number(parts.find((part) => part.type === "day")!.value);
  const normalized = new Date(0);
  normalized.setUTCFullYear(year, month - 1, day);
  return Math.floor(normalized.getTime() / 86_400_000);
}

export function duplicateHint(
  existingTx: Array<{ amount: Money; occurredAt: Date }>,
  suggestion: Suggestion,
  timeZone = "UTC",
): boolean {
  if (!suggestion.amount || !suggestion.occurredAt) return false;
  const suggestionAmount = suggestion.amount;
  const occurredAt = new Date(
    Number(suggestion.occurredAt.seconds) * 1000 + Math.floor(Number(suggestion.occurredAt.nanos) / 1e6),
  );
  const suggestionDay = calendarDay(occurredAt, timeZone);

  return existingTx.some((tx) => {
    if (tx.amount.currencyCode !== suggestionAmount.currencyCode) return false;
    if (tx.amount.amountMinor !== suggestionAmount.amountMinor) return false;
    return Math.abs(calendarDay(tx.occurredAt, timeZone) - suggestionDay) <= 1;
  });
}

export function prefillFallback(
  suggestion: Suggestion,
  accounts: Account[],
): Account | null {
  if (!suggestion.amount) return null;
  const currency = suggestion.amount.currencyCode;
  const matches = accounts.filter((account) => account.currencyCode === currency);
  return matches.length === 1 ? matches[0]! : null;
}
