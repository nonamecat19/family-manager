import assert from "node:assert/strict";
import test from "node:test";

import { connectByAddress } from "./connect-flow.ts";

test("known controller connects by address without requiring a scan", async () => {
  const calls: string[] = [];
  const id = await connectByAddress("BE:69:07:07:9F:08", async (address) => {
    calls.push(`connect:${address}`);
  }, async () => {
    calls.push("scan");
    throw new Error("not found");
  }, async () => {
    calls.push("disconnect");
  });
  assert.equal(id, "BE:69:07:07:9F:08");
  assert.deepEqual(calls, ["connect:BE:69:07:07:9F:08"]);
});

test("failed direct connection falls back to scanning", async () => {
  const calls: string[] = [];
  const id = await connectByAddress("BE:69:07:07:9F:08", async (address) => {
    calls.push(`connect:${address}`);
    if (calls.length === 1) throw new Error("not ready");
  }, async (address) => {
    calls.push(`scan:${address}`);
    return address;
  }, async () => {
    calls.push("disconnect");
  });
  assert.equal(id, "BE:69:07:07:9F:08");
  assert.deepEqual(calls, ["connect:BE:69:07:07:9F:08", "disconnect", "scan:BE:69:07:07:9F:08", "connect:BE:69:07:07:9F:08"]);
});

test("stalled direct connection is cancelled before scanning", async () => {
  const calls: string[] = [];
  const id = await connectByAddress("BE:69:07:07:9F:08", async () => {
    calls.push("connect");
    if (calls.length === 1) await new Promise<void>(() => undefined);
  }, async (address) => {
    calls.push("scan");
    return address;
  }, async () => {
    calls.push("disconnect");
  }, 5);
  assert.equal(id, "BE:69:07:07:9F:08");
  assert.deepEqual(calls, ["connect", "disconnect", "scan", "connect"]);
});
