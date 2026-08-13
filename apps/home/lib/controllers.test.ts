import assert from "node:assert/strict";
import test from "node:test";

import { defaultControllers, migrateAddresses, normalizeControllers } from "./controllers.ts";

test("new controllers have the requested names and addresses", () => {
  const controllers = defaultControllers();
  assert.deepEqual(controllers.map(({ name, address }) => ({ name, address })), [
    { name: "Kitchen", address: "BE:69:07:07:9F:08" },
    { name: "Bedroom", address: "24:09:14:09:3F:04" },
  ]);
});

test("legacy default address migrates while customized addresses remain", () => {
  assert.equal(migrateAddresses(["BE:69:07:07:9F:0", "24:09:14:09:3F:04"])[0].address, "BE:69:07:07:9F:08");
  assert.equal(migrateAddresses(["AA:BB:CC:DD:EE:FF", "24:09:14:09:3F:04"])[0].address, "AA:BB:CC:DD:EE:FF");
  assert.deepEqual(migrateAddresses(["BE:69:07:07:9F:00", "BE:69:07:07:9F:08"]).map(({ address }) => address), [
    "BE:69:07:07:9F:00",
    "BE:69:07:07:9F:08",
  ]);
});

test("settings validate names, addresses, and custom colors", () => {
  const settings = defaultControllers();
  settings[0] = { name: " Kitchen ", address: "be:69:07:07:9f:08", customColors: ["#aabbcc", "AABBCC"] };
  assert.deepEqual(normalizeControllers(settings)[0], { name: "Kitchen", address: "BE:69:07:07:9F:08", customColors: ["#AABBCC"] });
  settings[0].name = " ";
  assert.throws(() => normalizeControllers(settings));
});
