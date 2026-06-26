import assert from "node:assert/strict";
import { test } from "node:test";

import { appExtra, authUrlOf } from "./appExtra.ts";

type Cast = { apiBaseUrl?: string; serviceUrls?: Record<string, string>; telegramBot?: string } | undefined;

const inputs: [string, unknown][] = [
  ["no expo config", undefined],
  ["no extra", null],
  ["an empty extra", {}],
  [
    "a full production extra",
    {
      apiEnv: "production",
      telegramBot: "fm_finance_bot",
      apiBaseUrl: "https://api.example.test",
      serviceUrls: { auth: "https://auth.example.test", family: "https://family.example.test" },
      googleWebClientId: "client.apps.example",
    },
  ],
  ["services without auth", { apiBaseUrl: "http://10.0.2.2:8083", serviceUrls: { family: "http://10.0.2.2:8082" } }],
  ["empty strings stay as written", { apiBaseUrl: "", telegramBot: "", serviceUrls: { auth: "" } }],
];

test("appExtra gives what the layouts' casts read, with the app's localhost default", () => {
  for (const defaultBaseUrl of ["http://localhost:8083", "http://localhost:8084", "http://localhost:8085", "http://localhost:8088"]) {
    for (const [name, raw] of inputs) {
      const cast = raw as Cast;
      const extra = appExtra(raw, defaultBaseUrl);
      assert.equal(extra.apiBaseUrl, cast?.apiBaseUrl ?? defaultBaseUrl, name);
      assert.equal(extra.serviceUrls, cast?.serviceUrls, name);
      assert.equal(extra.telegramBot, cast?.telegramBot, name);
      assert.equal(authUrlOf(extra), cast?.serviceUrls?.auth ?? cast?.apiBaseUrl ?? defaultBaseUrl, name);
    }
  }
});

test("appExtra passes the Google client id and the endpoint environment through unchanged", () => {
  const raw = { googleWebClientId: "client.apps.example", apiEnv: "local" };
  assert.equal(appExtra(raw, "http://localhost:8088").googleWebClientId, "client.apps.example");
  assert.equal(appExtra(raw, "http://localhost:8088").apiEnv, "local");
  assert.equal(appExtra(undefined, "http://localhost:8088").googleWebClientId, undefined);
  assert.equal(appExtra({}, "http://localhost:8088").apiEnv, undefined);
});

test("appExtra keeps the service table by reference, as the apps hand it to the clients", () => {
  const serviceUrls = { auth: "http://a", finance: "http://f" };
  assert.equal(appExtra({ serviceUrls }, "http://localhost:8083").serviceUrls, serviceUrls);
});

test("the auth URL is the auth service when listed, otherwise the API base", () => {
  assert.equal(authUrlOf({ apiBaseUrl: "http://base", serviceUrls: { auth: "http://auth" } }), "http://auth");
  assert.equal(authUrlOf({ apiBaseUrl: "http://base", serviceUrls: { family: "http://family" } }), "http://base");
  assert.equal(authUrlOf({ apiBaseUrl: "http://base", serviceUrls: undefined }), "http://base");
});
