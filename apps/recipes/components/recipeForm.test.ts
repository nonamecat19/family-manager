import assert from "node:assert/strict";
import { test } from "node:test";

import { base64ToBytes, EMPTY_FIELDS, fieldsFrom, patchRow, recipePayload } from "./recipeForm.ts";

test("the payload trims text and drops empty ingredient and step rows", () => {
  const payload = recipePayload({
    ...EMPTY_FIELDS,
    title: "  Borscht ",
    servings: "",
    prepMinutes: "10",
    kcal: "12,5",
    ingredients: [
      { name: " Beetroot ", amount: " 400 ", unit: " g " },
      { name: "  ", amount: "1", unit: "" },
    ],
    steps: [
      { instruction: "", durationMinutes: "5" },
      { instruction: " Simmer ", durationMinutes: "40" },
    ],
  });
  assert.equal(payload.title, "Borscht");
  assert.equal(payload.servings, 1);
  assert.equal(payload.prepSeconds, 600);
  assert.equal(payload.nutrition.kcal, 12.5);
  assert.deepEqual(payload.ingredients, [{ name: "Beetroot", amount: "400", unit: "g" }]);
  assert.deepEqual(payload.steps, [{ position: 1, instruction: "Simmer", durationSeconds: 2400 }]);
});

test("a loaded recipe fills the form and keeps one blank row when a list is empty", () => {
  const fields = fieldsFrom(
    {
      title: "Pancakes",
      description: "",
      servings: 4,
      prepSeconds: 125,
      cookSeconds: 0,
      categoryId: "c",
      subcategoryId: "",
      notes: "",
      rating: 3,
      nutrition: { kcal: 0, proteinG: 2.5, fatG: 0, carbsG: 0 },
      ingredients: [],
      steps: [{ instruction: "Mix", durationSeconds: 90 }],
    },
    (grams) => grams.toFixed(1),
  );
  assert.equal(fields.prepMinutes, "2");
  assert.equal(fields.kcal, "");
  assert.equal(fields.proteinG, "2.5");
  assert.deepEqual(fields.ingredients, [{ name: "", amount: "", unit: "" }]);
  assert.deepEqual(fields.steps, [{ instruction: "Mix", durationMinutes: "2" }]);
});

test("patchRow changes one row without touching the others", () => {
  const rows = [{ a: 1 }, { a: 2 }];
  assert.deepEqual(patchRow(rows, 1, { a: 3 }), [{ a: 1 }, { a: 3 }]);
  assert.deepEqual(rows, [{ a: 1 }, { a: 2 }]);
});

test("base64 decodes to the original bytes", () => {
  assert.deepEqual([...base64ToBytes("AQID")], [1, 2, 3]);
  assert.deepEqual([...base64ToBytes("AQI=")], [1, 2]);
});
