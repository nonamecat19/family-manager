import type { Suggestion, Money } from "@fm/sdk/capture/v1/capture_pb";
import type { Account } from "@fm/sdk/finance/v1/finance_pb";

function startOfDayInTz(date: Date, timeZone: string): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")!.value;
  const m = parts.find((p) => p.type === "month")!.value;
  const d = parts.find((p) => p.type === "day")!.value;
  return new Date(`${y}-${m}-${d}T00:00:00.000Z`);
}

function endOfDayInTz(date: Date, timeZone: string): Date {
  const start = startOfDayInTz(date, timeZone);
  return new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1);
}

export function duplicateHint(
  existingTx: Array<{ amount: Money; occurredAt: Date; timeZone: string }>,
  suggestion: Suggestion,
): boolean {
  if (!suggestion.amount || !suggestion.occurredAt) return false;
  const suggestionAmount = Number(suggestion.amount.amountMinor);
  const suggestionCurrency = suggestion.amount.currencyCode;
  const occurredAt = new Date(
    Number(suggestion.occurredAt.seconds) * 1000 + Math.floor(Number(suggestion.occurredAt.nanos) / 1e6),
  );
  const tz = suggestion.packageName ?? "UTC";
  const dayStart = startOfDayInTz(occurredAt, tz).getTime();
  const dayEnd = endOfDayInTz(occurredAt, tz).getTime();

  for (const tx of existingTx) {
    if (tx.amount.currencyCode !== suggestionCurrency) continue;
    const txAmount = Number(tx.amount.amountMinor);
    if (txAmount !== suggestionAmount) continue;
    const txOccurred = new Date(tx.occurredAt);
    if (txOccurred.getTime() >= dayStart && txOccurred.getTime() <= dayEnd) {
      return true;
    }
  }
  return false;
}

export function prefillFallback(
  suggestion: Suggestion,
  accounts: Account[],
): Account | null {
  if (!suggestion.amount) return null;
  const currency = suggestion.amount.currencyCode;
  const matches = accounts.filter((a) => a.currencyCode === currency);
  if (matches.length === 1) return matches[0]!;
  return null;
}