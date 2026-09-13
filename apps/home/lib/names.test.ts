import assert from "node:assert/strict";
import test from "node:test";

import { shownName, storedName } from "./names.ts";

const uk = (key: string) => (key === "controller.kitchen" ? "Кухня" : "Спальня");

test("untouched default names follow the language and custom names stay as typed", () => {
  assert.equal(shownName(0, "Kitchen", uk), "Кухня");
  assert.equal(shownName(1, "Kitchen", uk), "Kitchen");
  assert.equal(shownName(0, "Desk", uk), "Desk");
  assert.equal(storedName(0, " Кухня ", uk), "Kitchen");
  assert.equal(storedName(1, "Кухня", uk), "Кухня");
});
