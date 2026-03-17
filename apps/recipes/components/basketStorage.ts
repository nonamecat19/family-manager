import { readStoreValue, removeStoreValuesByPrefix, writeStoreValue } from "@fm/widgets";

import type { BasketStore } from "./basketState.ts";

export const nativeBasketStore: BasketStore = {
  read: readStoreValue,
  write: writeStoreValue,
  removeByPrefix: removeStoreValuesByPrefix,
};
