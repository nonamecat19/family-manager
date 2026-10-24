import * as SecureStore from "expo-secure-store";

import type { PendingSuggestionConfirmation, SuggestionConfirmationStore } from "@fm/api/capture";

const keyPrefix = "family-manager.capture-confirmation.";
let writeQueue = Promise.resolve();

function storageKey(suggestionId: string): string {
  if (!/^[A-Za-z0-9._-]+$/.test(suggestionId)) {
    throw new Error("Suggestion id contains unsupported storage-key characters");
  }
  return `${keyPrefix}${suggestionId}`;
}

function serialize(value: PendingSuggestionConfirmation): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    typeof item === "bigint" ? { $bigint: item.toString() } : item,
  );
}

function deserialize(raw: string, suggestionId: string): PendingSuggestionConfirmation {
  const value = JSON.parse(raw, (_key, item: unknown): unknown => {
    if (
      item !== null &&
      typeof item === "object" &&
      "$bigint" in item &&
      typeof item.$bigint === "string"
    ) {
      return BigInt(item.$bigint);
    }
    return item;
  }) as PendingSuggestionConfirmation;
  if (
    value === null ||
    typeof value !== "object" ||
    value.suggestionId !== suggestionId ||
    !value.createRequest ||
    typeof value.createRequest.idempotencyKey !== "string" ||
    value.createRequest.idempotencyKey.length === 0
  ) {
    throw new Error("Stored suggestion confirmation is invalid");
  }
  return value;
}

function exclusive<T>(operation: () => Promise<T>): Promise<T> {
  const result = writeQueue.then(operation, operation);
  writeQueue = result.then(() => undefined, () => undefined);
  return result;
}

export const suggestionConfirmationStore: SuggestionConfirmationStore = {
  getOrCreate: (suggestionId, create) =>
    exclusive(async () => {
      const key = storageKey(suggestionId);
      const existing = await SecureStore.getItemAsync(key);
      if (existing !== null) return deserialize(existing, suggestionId);
      const value = create();
      await SecureStore.setItemAsync(key, serialize(value));
      return value;
    }),
  save: (value) =>
    exclusive(async () => {
      await SecureStore.setItemAsync(storageKey(value.suggestionId), serialize(value));
    }),
  remove: (suggestionId) => exclusive(() => SecureStore.deleteItemAsync(storageKey(suggestionId))),
};
