import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);

test("native dialogs and system surfaces stay light, as the screens do", () => {
  const config = require("../app.config.js") as { expo: { userInterfaceStyle?: string } };
  assert.equal(config.expo.userInterfaceStyle, "light");
});
