import assert from "node:assert/strict";
import { test } from "node:test";

import { en } from "./i18n/translations/en.ts";
import { uk } from "./i18n/translations/uk.ts";
import { recipeCountLabel, showRecipesLabel, type TFunc } from "./organic/format.ts";

function translator(catalog: Record<string, unknown>, locale: string): TFunc {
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

test("the header count is exact once every page is loaded", () => {
  assert.equal(recipeCountLabel(english, 150, false), "150 recipes");
  assert.equal(recipeCountLabel(english, 1, false), "1 recipe");
  assert.equal(recipeCountLabel(ukrainian, 150, false), "150 рецептів");
  assert.equal(recipeCountLabel(ukrainian, 3, false), "3 рецепти");
});

test("a list with another page claims only what it has loaded", () => {
  assert.equal(recipeCountLabel(english, 30, true), "30+ recipes");
  assert.equal(recipeCountLabel(ukrainian, 30, true), "30+ рецептів");
  assert.equal(recipeCountLabel(ukrainian, 21, true), "21+ рецепт");
  assert.equal(recipeCountLabel(ukrainian, 32, true), "32+ рецепти");
});

test("the filter sheet button follows the same rule", () => {
  assert.equal(showRecipesLabel(english, 12, false), "Show 12 recipes");
  assert.equal(showRecipesLabel(english, 30, true), "Show 30+ recipes");
  assert.equal(showRecipesLabel(ukrainian, 30, true), "Показати 30+ рецептів");
  assert.equal(showRecipesLabel(ukrainian, 11, false), "Показати 11 рецептів");
});
