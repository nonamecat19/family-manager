import assert from "node:assert/strict";
import { test } from "node:test";

import type { Suggestion } from "@fm/sdk/capture/v1/capture_pb";
import type { Clients } from "./client.ts";
import {
  confirmSuggestionWithFinance,
  Direction,
  suggestionFinanceRequest,
  suggestionOccurredOn,
  type PendingSuggestionConfirmation,
  type SuggestionConfirmationStore,
} from "./captureConfirmation.ts";

function sampleSuggestion(overrides: Partial<Suggestion> = {}): Suggestion {
  return {
    id: "suggestion-1",
    notificationId: "notification-1",
    status: 1,
    amount: { amountMinor: 1234n, currencyCode: "UAH" },
    direction: Direction.DEBIT,
    merchant: "Market",
    cardHint: "1234",
    balance: undefined,
    parserId: "bank",
    occurredAt: { seconds: 1_782_828_000n, nanos: 0 } as Suggestion["occurredAt"],
    suggestedAccountId: "account-1",
    suggestedCategoryId: "category-1",
    financeTransactionId: "",
    packageName: "bank.app",
    createdAt: undefined,
    decidedAt: undefined,
    ...overrides,
  } as Suggestion;
}

class MemoryStore implements SuggestionConfirmationStore {
  readonly records = new Map<string, PendingSuggestionConfirmation>();

  async getOrCreate(
    suggestionId: string,
    create: () => PendingSuggestionConfirmation,
  ): Promise<PendingSuggestionConfirmation> {
    let record = this.records.get(suggestionId);
    if (!record) {
      record = create();
      this.records.set(suggestionId, record);
    }
    return record;
  }

  async save(value: PendingSuggestionConfirmation): Promise<void> {
    this.records.set(value.suggestionId, value);
  }

  async remove(suggestionId: string): Promise<void> {
    this.records.delete(suggestionId);
  }
}

test("suggestion finance request maps fields and the device-local calendar date", () => {
  const suggestion = sampleSuggestion({
    direction: Direction.CREDIT,
    occurredAt: { seconds: 1_782_828_000n, nanos: 0 } as Suggestion["occurredAt"],
  });
  const date = new Date(1_782_828_000_000);
  const expectedDate = [
    date.getFullYear().toString().padStart(4, "0"),
    (date.getMonth() + 1).toString().padStart(2, "0"),
    date.getDate().toString().padStart(2, "0"),
  ].join("-");
  const request = suggestionFinanceRequest(suggestion, "account", "category", "key");

  assert.equal(suggestionOccurredOn(suggestion), expectedDate);
  assert.equal(request.type, 2);
  assert.equal(request.accountId, "account");
  assert.equal(request.categoryId, "category");
  assert.equal(request.amount?.amountMinor, 1234n);
  assert.equal(request.amount?.currencyCode, "UAH");
  assert.equal(request.merchant, "Market");
  assert.equal(request.idempotencyKey, "key");
});

test("confirmation persists the create request and transaction id before each dependent RPC", async () => {
  const store = new MemoryStore();
  const events: string[] = [];
  let financeCalls = 0;
  const clients = {
    finance: {
      createTransaction: async (request: PendingSuggestionConfirmation["createRequest"]) => {
        events.push(`create:${store.records.has("suggestion-1")}:${request.idempotencyKey}`);
        financeCalls += 1;
        return { transaction: { id: "finance-transaction-1" } };
      },
    },
    capture: {
      confirmSuggestion: async (request: {
        suggestionId: string;
        financeTransactionId: string;
        accountId: string;
        categoryId: string;
      }) => {
        events.push(`confirm:${store.records.get(request.suggestionId)?.financeTransactionId}`);
        return { suggestion: sampleSuggestion({ financeTransactionId: request.financeTransactionId }) };
      },
    },
  } as unknown as Pick<Clients, "capture" | "finance">;

  await confirmSuggestionWithFinance(clients, store, {
    suggestion: sampleSuggestion(),
    accountId: "account-1",
    categoryId: "category-1",
  });

  assert.equal(financeCalls, 1);
  assert.match(events[0] ?? "", /^create:true:/);
  assert.equal(events[1], "confirm:finance-transaction-1");
  assert.equal(store.records.has("suggestion-1"), false);
});

test("retry after capture confirmation failure reuses the saved finance transaction", async () => {
  const store = new MemoryStore();
  const events: string[] = [];
  let financeCalls = 0;
  let captureCalls = 0;
  const clients = {
    finance: {
      createTransaction: async (request: PendingSuggestionConfirmation["createRequest"]) => {
        financeCalls += 1;
        return { transaction: { id: `transaction-${request.idempotencyKey}` } };
      },
    },
    capture: {
      confirmSuggestion: async (request: { suggestionId: string; financeTransactionId: string }) => {
        captureCalls += 1;
        events.push(request.financeTransactionId);
        if (captureCalls === 1) throw new Error("temporary capture failure");
        return { suggestion: sampleSuggestion({ financeTransactionId: request.financeTransactionId }) };
      },
    },
  } as unknown as Pick<Clients, "capture" | "finance">;
  const input = {
    suggestion: sampleSuggestion(),
    accountId: "account-1",
    categoryId: "category-1",
  };

  await assert.rejects(confirmSuggestionWithFinance(clients, store, input), /temporary capture failure/);
  const persisted = store.records.get("suggestion-1");
  assert.ok(persisted?.financeTransactionId);
  await confirmSuggestionWithFinance(clients, store, input);

  assert.equal(financeCalls, 1);
  assert.equal(events[0], events[1]);
  assert.equal(store.records.has("suggestion-1"), false);
});
