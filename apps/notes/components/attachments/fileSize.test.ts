import assert from "node:assert/strict";
import { test } from "node:test";

import { fileSize, type SizeKey } from "./fileSize.ts";

const units: Record<SizeKey, string> = {
  "files.sizeBytes": "{size} B",
  "files.sizeKilobytes": "{size} KB",
  "files.sizeMegabytes": "{size} MB",
};

const t = (key: SizeKey, values: { size: string }) => units[key].replace("{size}", values.size);
const en = (value: number, options?: Intl.NumberFormatOptions) => new Intl.NumberFormat("en", options).format(value);
const uk = (value: number, options?: Intl.NumberFormatOptions) => new Intl.NumberFormat("uk", options).format(value);

test("a small file is never shown as 0.0 MB", () => {
  assert.equal(fileSize(0, t, en), "0 B");
  assert.equal(fileSize(42, t, en), "42 B");
  assert.equal(fileSize(1536, t, en), "1.5 KB");
  assert.equal(fileSize(200 * 1024, t, en), "200 KB");
});

test("larger files keep one decimal of megabytes", () => {
  assert.equal(fileSize(1.25 * 1024 * 1024, t, en), "1.3 MB");
  assert.equal(fileSize(10 * 1024 * 1024, t, en), "10 MB");
});

test("the number follows the locale", () => {
  assert.equal(fileSize(1536, t, uk), "1,5 KB");
});
