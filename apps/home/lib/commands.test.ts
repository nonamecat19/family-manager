import assert from "node:assert/strict";
import test from "node:test";

import { commandFrame } from "./commands.ts";

test("builds the supplied MELK-OA10 command frames", () => {
  assert.deepEqual(commandFrame("MELK-OA10", { kind: "on" }), [0x7e, 0x04, 0x04, 0x01, 0xff, 0xff, 0xff, 0x00, 0xef]);
  assert.deepEqual(commandFrame("MELK-OA10", { kind: "off" }), [0x7e, 0x04, 0x04, 0x00, 0x00, 0x00, 0xff, 0x00, 0xef]);
  assert.deepEqual(commandFrame("MELK-OA10", { kind: "set", color: "#FF0080" }), [0x7e, 0x07, 0x05, 0x03, 0xff, 0x00, 0x80, 0x10, 0xef]);
  assert.deepEqual(commandFrame("MELK-OA10", { kind: "brightness", value: 100 }), [0x7e, 0x04, 0x01, 100, 0xff, 0xff, 0xff, 0x00, 0xef]);
});

test("builds the supplied HiLighting command frames", () => {
  assert.deepEqual(commandFrame("HiLighting", { kind: "on" }), [0x55, 0x01, 0x02, 0x01]);
  assert.deepEqual(commandFrame("HiLighting", { kind: "off" }), [0x55, 0x01, 0x02, 0x00]);
  assert.deepEqual(commandFrame("HiLighting", { kind: "set", color: "FF0080" }), [0x55, 0x07, 0x01, 0xff, 0x00, 0x80]);
  assert.deepEqual(commandFrame("HiLighting", { kind: "brightness", value: 100 }), [0x55, 0x03, 0x01, 0xff, 15]);
});

test("rejects invalid color and brightness before writing", () => {
  assert.throws(() => commandFrame("MELK-OA10", { kind: "set", color: "red" }));
  assert.throws(() => commandFrame("HiLighting", { kind: "brightness", value: 101 }));
});
