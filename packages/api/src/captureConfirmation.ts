import { Direction, type Suggestion } from "@fm/sdk/capture/v1/capture_pb";
import { TransactionType } from "@fm/sdk/finance/v1/finance_pb";
import type { Clients } from "./client.ts";

export { Direction };

export type SuggestionCreateRequest = Parameters<Clients["finance"]["createTransaction"]>[0];

export interface PendingSuggestionConfirmation {
  suggestionId: string;
  createRequest: SuggestionCreateRequest;
  financeTransactionId?: string;
}

export interface SuggestionConfirmationStore {
  getOrCreate(
    suggestionId: string,
    create: () => PendingSuggestionConfirmation,
  ): Promise<PendingSuggestionConfirmation>;
  save(value: PendingSuggestionConfirmation): Promise<void>;
  remove(suggestionId: string): Promise<void>;
}

export function suggestionOccurredOn(suggestion: Suggestion): string {
  const occurredAt = suggestion.occurredAt;
  if (!occurredAt) throw new Error("Suggestion has no occurred_at timestamp");
  const date = new Date(Number(occurredAt.seconds) * 1000);
  const year = date.getFullYear().toString().padStart(4, "0");
  const month = (date.getMonth() + 1).toString().padStart(2, "0");
  const day = date.getDate().toString().padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function suggestionFinanceRequest(
  suggestion: Suggestion,
  accountId: string,
  categoryId: string,
  idempotencyKey: string,
): SuggestionCreateRequest {
  if (!suggestion.amount) throw new Error("Suggestion has no amount");
  return {
    type: suggestion.direction === Direction.CREDIT ? TransactionType.INCOME : TransactionType.EXPENSE,
    accountId,
    categoryId,
    amount: {
      amountMinor: suggestion.amount.amountMinor,
      currencyCode: suggestion.amount.currencyCode,
    },
    occurredOn: suggestionOccurredOn(suggestion),
    note: "",
    merchant: suggestion.merchant,
    memberId: "",
    templateId: "",
    idempotencyKey,
  };
}

function newIdempotencyKey(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export async function confirmSuggestionWithFinance(
  clients: Pick<Clients, "capture" | "finance">,
  store: SuggestionConfirmationStore,
  input: { suggestion: Suggestion; accountId: string; categoryId: string },
) {
  const suggestionId = input.suggestion.id;
  let pending = await store.getOrCreate(suggestionId, () => ({
    suggestionId,
    createRequest: suggestionFinanceRequest(
      input.suggestion,
      input.accountId,
      input.categoryId,
      newIdempotencyKey(),
    ),
  }));

  if (!pending.financeTransactionId) {
    const response = await clients.finance.createTransaction(pending.createRequest);
    const financeTransactionId = response.transaction?.id;
    if (!financeTransactionId) throw new Error("Finance did not return a transaction id");
    pending = { ...pending, financeTransactionId };
    await store.save(pending);
  }

  const response = await clients.capture.confirmSuggestion({
    suggestionId,
    financeTransactionId: pending.financeTransactionId,
    accountId: pending.createRequest.accountId,
    categoryId: pending.createRequest.categoryId,
  });
  await store.remove(suggestionId);
  return response.suggestion;
}
