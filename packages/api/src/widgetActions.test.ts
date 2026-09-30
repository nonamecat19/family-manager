import assert from "node:assert/strict";
import { test } from "node:test";

import type { Clients } from "./client.ts";
import {
  widgetCreateNote,
  widgetCreateTransaction,
  widgetLogTemplate,
  type WidgetCreateNoteInput,
  type WidgetCreateTransactionInput,
  type WidgetLogTemplateInput,
} from "./widgetActions.ts";

function fakeClients(overrides: Record<string, unknown>): Clients {
  return overrides as unknown as Clients;
}

test("widgetLogTemplate forwards the request and supplies an idempotency key", async () => {
  let received: Record<string, unknown> | undefined;
  const transaction = { id: "transaction-1" };
  const clients = fakeClients({
    finance: {
      logTemplate: async (input: Record<string, unknown>) => {
        received = input;
        return { transaction };
      },
    },
  });

  const result = await widgetLogTemplate(
    clients,
    {
      templateId: "template-1",
      occurredOn: "2026-10-10",
    } as WidgetLogTemplateInput,
  );

  assert.deepEqual(received, {
    templateId: "template-1",
    occurredOn: "2026-10-10",
    idempotencyKey: received?.idempotencyKey,
  });
  assert.equal(typeof received?.idempotencyKey, "string");
  assert.notEqual(received?.idempotencyKey, "");
  assert.equal(result, transaction);
});

test("widgetCreateTransaction preserves a caller-provided idempotency key", async () => {
  let received: Record<string, unknown> | undefined;
  const transaction = { id: "transaction-2" };
  const clients = fakeClients({
    finance: {
      createTransaction: async (input: Record<string, unknown>) => {
        received = input;
        return { transaction };
      },
    },
  });
  const request = {
    type: 1,
    accountId: "account-1",
    categoryId: "category-1",
    occurredOn: "2026-10-10",
    idempotencyKey: "widget-action-1",
  } as WidgetCreateTransactionInput;

  const result = await widgetCreateTransaction(clients, request);

  assert.equal(received?.idempotencyKey, "widget-action-1");
  assert.equal(received?.accountId, "account-1");
  assert.equal(received?.categoryId, "category-1");
  assert.equal(result, transaction);
});

test("widgetCreateNote calls Notes CreateNote and returns its note", async () => {
  let received: unknown;
  const note = { id: "note-1", title: "Captured from widget" };
  const clients = fakeClients({
    notes: {
      createNote: async (input: unknown) => {
        received = input;
        return { note };
      },
    },
  });
  const request = {
    notebookId: "notebook-1",
    title: "Captured from widget",
    blocks: [],
    clientId: "widget-client-1",
  } as WidgetCreateNoteInput;

  const result = await widgetCreateNote(clients, request);

  assert.equal(received, request);
  assert.equal(result, note);
});
