import assert from "node:assert/strict";
import test from "node:test";
import type { Characteristic } from "react-native-ble-manager";

import { identifyProfile } from "./profile.ts";

test("identifies the two controller GATT profiles", () => {
  const melk = [{ service: "0000FFF0-0000-1000-8000-00805F9B34FB", characteristic: "0000FFF3-0000-1000-8000-00805F9B34FB", properties: { WriteWithoutResponse: "WriteWithoutResponse" } }] as Characteristic[];
  const hiLighting = [{ service: "6E400001-B5A3-F393-E0A9-E50E24DCCA9E", characteristic: "6E400002-B5A3-F393-E0A9-E50E24DCCA9E", properties: { Write: "Write" } }] as Characteristic[];
  assert.deepEqual(identifyProfile(melk), { profile: "MELK-OA10", service: "0000FFF0-0000-1000-8000-00805F9B34FB", characteristic: "0000FFF3-0000-1000-8000-00805F9B34FB", withResponse: false });
  assert.deepEqual(identifyProfile(hiLighting), { profile: "HiLighting", service: "6E400001-B5A3-F393-E0A9-E50E24DCCA9E", characteristic: "6E400002-B5A3-F393-E0A9-E50E24DCCA9E", withResponse: true });
});

test("identifies Kitchen when Android reports 16-bit Bluetooth UUIDs", () => {
  const characteristics = [{ service: "FFF0", characteristic: "FFF3", properties: { WriteWithoutResponse: "WriteWithoutResponse" } }] as Characteristic[];
  assert.deepEqual(identifyProfile(characteristics), { profile: "MELK-OA10", service: "FFF0", characteristic: "FFF3", withResponse: false });
});

test("rejects an unrelated or read-only characteristic", () => {
  const readOnly = [{ service: "0000fff0-0000-1000-8000-00805f9b34fb", characteristic: "0000fff3-0000-1000-8000-00805f9b34fb", properties: { Read: "Read" } }] as Characteristic[];
  assert.equal(identifyProfile(readOnly), null);
  assert.equal(identifyProfile([]), null);
});
