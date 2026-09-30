import type { Clients } from "./client.ts";

type IdempotentRequest<T> = Omit<
  T,
  "idempotencyKey" | "$typeName"
> & { idempotencyKey?: string };

export type WidgetLogTemplateInput = IdempotentRequest<
  Parameters<Clients["finance"]["logTemplate"]>[0]
>;
export type WidgetCreateTransactionInput = IdempotentRequest<
  Parameters<Clients["finance"]["createTransaction"]>[0]
>;
export type WidgetCreateNoteInput = Omit<
  Parameters<Clients["notes"]["createNote"]>[0],
  "$typeName"
>;

function idempotencyKey(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 15)}`;
}

export async function widgetLogTemplate(
  clients: Clients,
  input: WidgetLogTemplateInput,
) {
  const response = await clients.finance.logTemplate({
    ...input,
    idempotencyKey: input.idempotencyKey || idempotencyKey(),
  });
  return response.transaction ?? null;
}

export async function widgetCreateTransaction(
  clients: Clients,
  input: WidgetCreateTransactionInput,
) {
  const response = await clients.finance.createTransaction({
    ...input,
    idempotencyKey: input.idempotencyKey || idempotencyKey(),
  });
  return response.transaction ?? null;
}

export async function widgetCreateNote(
  clients: Clients,
  input: WidgetCreateNoteInput,
) {
  const response = await clients.notes.createNote(input);
  return response.note ?? null;
}
