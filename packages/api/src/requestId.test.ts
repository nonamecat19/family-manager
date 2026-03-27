import assert from "node:assert/strict";
import { test } from "node:test";

import { Code, ConnectError } from "@connectrpc/connect";

import { REQUEST_ID_HEADER, newRequestId, requestIdInterceptor } from "./requestId.ts";

test("ids are hex, short, and distinct", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 500; i++) {
    const id = newRequestId();
    assert.match(id, /^[0-9a-f]{12}$/, `unexpected shape: ${id}`);
    assert.equal(seen.has(id), false, `repeated id ${id}`);
    seen.add(id);
  }
});

test("ids satisfy the bound services enforce", () => {
  const id = newRequestId();
  assert.ok(id.length <= 64);
  assert.match(id, /^[\x21-\x7e]+$/);
});

function fakeRequest(headers: Record<string, string> = {}) {
  return { header: new Headers(headers) };
}

test("the interceptor stamps an id on an unmarked request", async () => {
  const req = fakeRequest();
  let seen: string | null = null;

  await requestIdInterceptor(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (async (r: any) => {
      seen = r.header.get(REQUEST_ID_HEADER);
      return {} as never;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  )(req as any);

  assert.match(seen ?? "", /^[0-9a-f]{12}$/);
});

test("an id already present is left alone", async () => {
  const req = fakeRequest({ [REQUEST_ID_HEADER]: "abc123" });
  let seen: string | null = null;

  await requestIdInterceptor(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (async (r: any) => {
      seen = r.header.get(REQUEST_ID_HEADER);
      return {} as never;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  )(req as any);

  assert.equal(seen, "abc123");
});

test("a failed call carries the id it was sent with", async () => {
  const req = fakeRequest({ [REQUEST_ID_HEADER]: "abc123" });
  const failure = new ConnectError("no", Code.NotFound);

  await assert.rejects(
    requestIdInterceptor(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (async () => {
        throw failure;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      }) as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    )(req as any),
  );

  assert.equal(failure.metadata.get(REQUEST_ID_HEADER), "abc123");
});
