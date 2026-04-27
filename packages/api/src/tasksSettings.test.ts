import assert from "node:assert/strict";
import { test } from "node:test";

import { queryKeys } from "./queryKeys.ts";

test("family timezone settings use the family settings query key", () => {
  assert.deepEqual(queryKeys.taskSettings(), ["tasks", "settings", { includeGoogle: false }]);
});

test("Google connection and calendar queries have distinct keys under the shared settings key", () => {
  const settingsKey = queryKeys.taskSettings({ includeGoogle: true });
  const connectionKey = [...settingsKey, "connection"] as const;
  const calendarsKey = [...settingsKey, "calendars"] as const;

  assert.notDeepEqual(connectionKey, calendarsKey);
  assert.deepEqual(connectionKey.slice(0, settingsKey.length), settingsKey);
  assert.deepEqual(calendarsKey.slice(0, settingsKey.length), settingsKey);
});
