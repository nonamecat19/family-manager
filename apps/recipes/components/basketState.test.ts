import assert from "node:assert/strict";
import { test } from "node:test";

import {
  basketKey,
  cleanUpBaskets,
  dropOtherBaskets,
  EMPTY_BASKET,
  loadBasket,
  parseBasket,
  toggleIngredient,
  updateBasket,
  type BasketStore,
} from "./basketState.ts";

function memoryStore() {
  const values = new Map<string, string>();
  const store: BasketStore = {
    read: (key) => values.get(key) ?? null,
    write: (key, value) => {
      values.set(key, value);
    },
    removeByPrefix: (prefix) => {
      for (const key of [...values.keys()]) if (key.startsWith(prefix)) values.delete(key);
    },
  };
  return { store, values };
}

test("the key is scoped to the user and the family", () => {
  assert.equal(basketKey("u", "f"), "recipes.basket.v1.u.f");
  assert.equal(basketKey(undefined, "f"), null);
  assert.equal(basketKey("u", ""), null);
});

test("garbage parses as no basket", () => {
  assert.equal(parseBasket("{"), null);
  assert.equal(parseBasket(JSON.stringify({ items: 1 })), null);
});

test("a change applies on top of what another writer stored", () => {
  const { store } = memoryStore();
  updateBasket(store, "recipes.basket.v1.u.f", EMPTY_BASKET, (state) => toggleIngredient(state, "milk|l"));
  const next = updateBasket(store, "recipes.basket.v1.u.f", EMPTY_BASKET, (state) =>
    toggleIngredient(state, "eggs|"),
  );
  assert.deepEqual(next.checked, { "milk|l": true, "eggs|": true });
});

test("without a key the change stays in memory", () => {
  const { store, values } = memoryStore();
  const next = updateBasket(store, null, EMPTY_BASKET, (state) => toggleIngredient(state, "a|b"));
  assert.deepEqual(next.checked, { "a|b": true });
  assert.equal(values.size, 0);
});

test("dropping other baskets keeps only the current one", () => {
  const { store, values } = memoryStore();
  store.write("recipes.basket.v1.u.f", JSON.stringify(EMPTY_BASKET));
  store.write("recipes.basket.v1.u.old", JSON.stringify(EMPTY_BASKET));
  store.write("fm.widget.snapshot.x", "1");
  dropOtherBaskets(store, "recipes.basket.v1.u.f");
  assert.deepEqual([...values.keys()].sort(), ["fm.widget.snapshot.x", "recipes.basket.v1.u.f"]);
  dropOtherBaskets(store, null);
  assert.equal(loadBasket(store, "recipes.basket.v1.u.f"), null);
});

test("a signed-in session that briefly lacks a family keeps every basket", () => {
  const { store, values } = memoryStore();
  store.write("recipes.basket.v1.u.f", JSON.stringify(EMPTY_BASKET));
  cleanUpBaskets(store, "authenticated", "u", "");
  cleanUpBaskets(store, "loading", "", "");
  assert.equal(values.size, 1);
  cleanUpBaskets(store, "authenticated", "u", "other");
  assert.equal(values.size, 0);
});

test("signing out drops every basket", () => {
  const { store, values } = memoryStore();
  store.write("recipes.basket.v1.u.f", JSON.stringify(EMPTY_BASKET));
  cleanUpBaskets(store, "anonymous", "", "");
  assert.equal(values.size, 0);
});
