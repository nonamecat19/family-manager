import assert from "node:assert/strict";
import { test } from "node:test";

import { en } from "../i18n/translations/en.ts";
import { uk } from "../i18n/translations/uk.ts";
import type { Translate } from "./format.ts";
import { pendingCountLabel } from "./pendingCount.ts";

function translator(catalog: Record<string, unknown>, locale: string): Translate {
  const rules = new Intl.PluralRules(locale);
  return (key, params) => {
    const leaf = catalog[key] as Record<string, string>;
    const count = Number(params?.count);
    const form = leaf[rules.select(count)] ?? leaf.other ?? "";
    return form.replace("{count}", String(count));
  };
}

const english = translator(en, "en");
const ukrainian = translator(uk, "uk");

test("the server total wins over the loaded rows", () => {
  assert.equal(pendingCountLabel(english, 150, 20, true), "150 pending");
  assert.equal(pendingCountLabel(ukrainian, 1, 1, false), "1 очікує");
});

test("without the total the loaded rows are exact only when no page is left", () => {
  assert.equal(pendingCountLabel(english, undefined, 12, false), "12 pending");
  assert.equal(pendingCountLabel(ukrainian, undefined, 12, false), "12 очікують");
  assert.equal(pendingCountLabel(english, undefined, 20, true), "20+ pending");
  assert.equal(pendingCountLabel(ukrainian, undefined, 20, true), "20+ очікують");
});
