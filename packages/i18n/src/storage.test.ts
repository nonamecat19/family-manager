import assert from "node:assert/strict";
import { test } from "node:test";

import { matchLocale } from "./languages.ts";
import {
  createLocaleSaver,
  createPendingChoice,
  legacyLocaleKey,
  LOCALE_KEY,
  PENDING_LOCALE_KEY,
  readStoredLocale,
  type LocaleStore,
} from "./storage.ts";

function store(initial: Record<string, string>, failWrites = false) {
  const data = new Map(Object.entries(initial));
  const api: LocaleStore = {
    getItemAsync: async (key) => data.get(key) ?? null,
    setItemAsync: async (key, value) => {
      if (failWrites) throw new Error("locked");
      data.set(key, value);
    },
    deleteItemAsync: async (key) => {
      data.delete(key);
    },
  };
  return { api, data };
}

test("a choice saved under an app's old key moves to the shared key", async () => {
  for (const app of ["finance", "recipes", "tasks"]) {
    const { api, data } = store({ [legacyLocaleKey(app)]: "en" });
    assert.equal(await readStoredLocale(api, app), "en");
    assert.deepEqual([...data], [[LOCALE_KEY, "en"]]);
    assert.equal(await readStoredLocale(api, app), "en");
  }
});

test("the shared key wins over a leftover old one", async () => {
  const { api } = store({ [LOCALE_KEY]: "uk", "fm.tasks.locale": "en" });
  assert.equal(await readStoredLocale(api, "tasks"), "uk");
});

test("a choice saved while the old key is being read is not overwritten", async () => {
  const { api, data } = store({ "fm.tasks.locale": "en" });
  const read = api.getItemAsync;
  api.getItemAsync = async (key) => {
    const value = await read(key);
    if (key === "fm.tasks.locale") data.set(LOCALE_KEY, "uk");
    return value;
  };
  assert.equal(await readStoredLocale(api, "tasks"), "uk");
  assert.equal(data.get(LOCALE_KEY), "uk");
});

test("a failed write keeps the old key and still returns the choice", async () => {
  const { api, data } = store({ "fm.finance.locale": "en" }, true);
  assert.equal(await readStoredLocale(api, "finance"), "en");
  assert.equal(data.get("fm.finance.locale"), "en");
});

test("nothing saved or an unknown value reads as no choice", async () => {
  assert.equal(await readStoredLocale(store({}).api, "tasks"), null);
  assert.equal(await readStoredLocale(store({ "fm.tasks.locale": "de" }).api, "tasks"), null);
});

test("a tag matches on its language subtag only", () => {
  assert.equal(matchLocale("en-US"), "en");
  assert.equal(matchLocale("UK_ua"), "uk");
  assert.equal(matchLocale("ukx"), null);
  assert.equal(matchLocale("de-DE"), null);
  assert.equal(matchLocale(undefined), null);
});

test("a choice made before sign-in is kept apart from the saved one until cleared", async () => {
  const { api, data } = store({});
  const pending = createPendingChoice(api);
  assert.equal(await pending.claim("ann"), null);
  await pending.write("en");
  assert.deepEqual([...data], [[PENDING_LOCALE_KEY, "en"]]);
  assert.equal(await createPendingChoice(api).claim("ann"), "en");
  await pending.clear();
  assert.equal(await pending.claim("ann"), null);
  assert.equal(data.size, 0);
});

test("a choice that could not be saved stays with the account that first took it", async () => {
  const pending = createPendingChoice(store({}).api);
  await pending.write("en");
  assert.equal(await pending.claim("ann"), "en");
  assert.equal(await pending.claim("bob"), null);
  assert.equal(await pending.claim("ann"), "en");
  await pending.write("uk");
  assert.equal(await pending.claim("bob"), "uk");
});

test("a choice made before sign-in survives a device without secure storage", async () => {
  const unavailable = async () => {
    throw new Error("unavailable");
  };
  const pending = createPendingChoice({
    getItemAsync: unavailable,
    setItemAsync: unavailable,
    deleteItemAsync: unavailable,
  });
  await pending.write("en");
  assert.equal(await pending.claim("ann"), "en");
  assert.equal(await pending.claim("bob"), null);
  await pending.clear();
  assert.equal(await pending.claim("ann"), null);
});

test("listeners hear a language once it is stored and only when it changes", async () => {
  const { api, data } = store({});
  const saver = createLocaleSaver(api);
  const heard: (string | undefined)[] = [];
  const stop = saver.subscribe(() => heard.push(data.get(LOCALE_KEY)));
  await saver.save("en");
  await saver.save("en");
  await saver.save("uk");
  stop();
  await saver.save("en");
  assert.deepEqual(heard, ["en", "uk"]);
});

test("a language that could not be stored is not announced", async () => {
  const saver = createLocaleSaver(store({}, true).api);
  let heard = 0;
  saver.subscribe(() => {
    heard += 1;
  });
  await saver.save("en");
  assert.equal(heard, 0);
});
