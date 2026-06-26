import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

import { Code, ConnectError, createClient, createRouterTransport } from "@connectrpc/connect";
import { TasksService } from "@fm/sdk/tasks/v1/tasks_pb";

import { SessionManager, type TokenStore, type Tokens } from "../../auth/src/session.ts";
import { refreshUnlessRotated } from "../../auth/src/refreshAccess.ts";
import { authInterceptor, authRecovery } from "./authRetry.ts";
import { isRefreshRejection } from "./errors.ts";

const authSession = new URL("../../auth/src/session.ts", import.meta.url).href;
register(
  `data:text/javascript,${encodeURIComponent(
    `export async function resolve(specifier, context, next) {
      if (specifier === "@fm/auth") return { url: ${JSON.stringify(authSession)}, shortCircuit: true };
      return next(specifier, context);
    }`,
  )}`,
);

const { createSessionRefresher, sessionRedirect } = await import("./session.ts");

interface Seen {
  url: string;
  method: string;
  contentType: string | null;
  authorization: string | null;
  body: unknown;
}

function authServer(answer: (path: string, body: Record<string, unknown>) => Response) {
  const seen: Seen[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const headers = new Headers(init?.headers);
    const raw = init?.body;
    const text = raw instanceof Uint8Array ? new TextDecoder().decode(raw) : String(raw ?? "{}");
    const body = JSON.parse(text) as Record<string, unknown>;
    seen.push({
      url,
      method: init?.method ?? "GET",
      contentType: headers.get("content-type"),
      authorization: headers.get("authorization"),
      body,
    });
    return answer(new URL(url).pathname, body);
  };
  return { seen, fetch: fetch as typeof globalThis.fetch };
}

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

test("refresh posts the refresh token as Connect JSON to the auth URL and converts the answer", async () => {
  const server = authServer(() => json({ accessToken: "a2", refreshToken: "r2", expiresIn: "900" }));
  const refresher = createSessionRefresher({ authUrl: "http://auth.test:8081", fetch: server.fetch, now: () => 1_000 });

  const tokens = await refresher.refresh("r1");

  assert.deepEqual(tokens, { accessToken: "a2", refreshToken: "r2", expiresAt: 901_000, generation: 0 });
  assert.equal(server.seen.length, 1);
  assert.equal(server.seen[0]!.url, "http://auth.test:8081/auth.v1.AuthService/Refresh");
  assert.equal(server.seen[0]!.method, "POST");
  assert.equal(server.seen[0]!.contentType, "application/json");
  assert.equal(server.seen[0]!.authorization, null);
  assert.deepEqual(server.seen[0]!.body, { refreshToken: "r1" });
});

test("refresh reads the clock after the answer arrives, like the root layouts", async () => {
  let clock = 5_000;
  const server = authServer(() => {
    clock = 7_000;
    return json({ accessToken: "a", refreshToken: "r", expiresIn: "60" });
  });
  const refresher = createSessionRefresher({ authUrl: "http://auth.test", fetch: server.fetch, now: () => clock });

  assert.equal((await refresher.refresh("r0")).expiresAt, 67_000);
});

test("refresh uses Date.now when no clock is given", async () => {
  const server = authServer(() => json({ accessToken: "a", refreshToken: "r", expiresIn: "1" }));
  const before = Date.now();
  const tokens = await createSessionRefresher({ authUrl: "http://auth.test", fetch: server.fetch }).refresh("r0");
  assert.ok(tokens.expiresAt >= before + 1_000 && tokens.expiresAt <= Date.now() + 1_000);
});

test("revoke posts Logout with the refresh token and resolves to nothing", async () => {
  const server = authServer(() => json({}));
  const refresher = createSessionRefresher({ authUrl: "http://auth.test/base", fetch: server.fetch });

  assert.equal(await refresher.revoke("r1"), undefined);
  assert.equal(server.seen[0]!.url, "http://auth.test/base/auth.v1.AuthService/Logout");
  assert.deepEqual(server.seen[0]!.body, { refreshToken: "r1" });
});

test("a refused refresh surfaces as a ConnectError the session treats as a rejection", async () => {
  const server = authServer(() => json({ code: "unauthenticated", message: "refresh token revoked" }, 401));
  const refresher = createSessionRefresher({ authUrl: "http://auth.test", fetch: server.fetch });

  const error = await refresher.refresh("r1").then(
    () => assert.fail("refresh should fail"),
    (e: unknown) => e,
  );
  assert.ok(error instanceof ConnectError);
  assert.equal(error.code, Code.Unauthenticated);
  assert.equal(isRefreshRejection(error), true);
});

test("an unreachable auth service is not a rejection, so the session survives", async () => {
  const fetch = (async () => {
    throw new TypeError("network request failed");
  }) as typeof globalThis.fetch;
  const refresher = createSessionRefresher({ authUrl: "http://auth.test", fetch });

  const error = await refresher.refresh("r1").then(
    () => assert.fail("refresh should fail"),
    (e: unknown) => e,
  );
  assert.equal(isRefreshRejection(error), false);
});

test("an unavailable auth service is not a rejection", async () => {
  const server = authServer(() => json({ code: "unavailable", message: "down" }, 503));
  const error = await createSessionRefresher({ authUrl: "http://auth.test", fetch: server.fetch })
    .refresh("r1")
    .then(
      () => assert.fail("refresh should fail"),
      (e: unknown) => e,
    );
  assert.equal(isRefreshRejection(error), false);
});

function memoryStore(initial: Tokens | null): TokenStore & { value: Tokens | null } {
  return {
    value: initial,
    async read() {
      return this.value;
    },
    async write(tokens) {
      this.value = tokens;
    },
    async clear() {
      this.value = null;
    },
  };
}

test("E50: a 401 forces one refresh through the refresher and the call is retried once", async () => {
  let rotation = 0;
  const server = authServer((path, body) => {
    assert.equal(path, "/auth.v1.AuthService/Refresh");
    assert.equal(body.refreshToken, `r${rotation}`);
    rotation += 1;
    return json({ accessToken: `a${rotation}`, refreshToken: `r${rotation}`, expiresIn: "900" });
  });
  const refresher = createSessionRefresher({ authUrl: "http://auth.test", fetch: server.fetch, now: () => 0 });
  const store = memoryStore({ accessToken: "a0", refreshToken: "r0", expiresAt: 900_000, generation: 0 });
  const manager = new SessionManager(store, refresher.refresh, () => 0, isRefreshRejection);
  const recovery = authRecovery((rejected) => refreshUnlessRotated(manager, rejected));

  const accepted = new Set(["a1"]);
  const applied: string[] = [];
  const headers: string[] = [];
  const transport = createRouterTransport(
    ({ service }) => {
      service(TasksService, {
        completeTask: (request, context) => {
          const value = context.requestHeader.get("Authorization") ?? "";
          headers.push(value);
          if (!accepted.has(value.replace(/^Bearer /, ""))) throw new ConnectError("expired", Code.Unauthenticated);
          applied.push(request.taskId);
          return {};
        },
      });
    },
    {
      transport: {
        interceptors: [
          authInterceptor(
            () => false,
            async () => (await manager.ensureFresh())?.accessToken ?? null,
            recovery,
          ),
        ],
      },
    },
  );

  await createClient(TasksService, transport).completeTask({ taskId: "t1" });

  assert.deepEqual(headers, ["Bearer a0", "Bearer a1"]);
  assert.deepEqual(applied, ["t1"]);
  assert.equal(server.seen.length, 1);
  assert.equal(store.value?.refreshToken, "r1");
});

test("E50: a refresher rejection ends the retry without a second call", async () => {
  const server = authServer(() => json({ code: "unauthenticated", message: "revoked" }, 401));
  const refresher = createSessionRefresher({ authUrl: "http://auth.test", fetch: server.fetch, now: () => 0 });
  const store = memoryStore({ accessToken: "a0", refreshToken: "r0", expiresAt: 900_000, generation: 0 });
  const manager = new SessionManager(store, refresher.refresh, () => 0, isRefreshRejection);
  const recovery = authRecovery((rejected) => refreshUnlessRotated(manager, rejected));

  let calls = 0;
  const transport = createRouterTransport(
    ({ service }) => {
      service(TasksService, {
        completeTask: () => {
          calls += 1;
          throw new ConnectError("expired", Code.Unauthenticated);
        },
      });
    },
    {
      transport: {
        interceptors: [
          authInterceptor(() => false, async () => (await manager.ensureFresh())?.accessToken ?? null, recovery),
        ],
      },
    },
  );

  await assert.rejects(createClient(TasksService, transport).completeTask({ taskId: "t1" }), (error: unknown) => {
    return error instanceof ConnectError && error.code === Code.Unauthenticated;
  });
  assert.equal(calls, 1);
  assert.equal(server.seen.length, 1);
  assert.equal(store.value, null);
});

const statuses = ["loading", "anonymous", "authenticated"] as const;
const segments = [undefined, "(auth)", "(app)", "+not-found", "invite"];

test("sessionRedirect matches the rule the four root layouts run", () => {
  const today = (status: (typeof statuses)[number], first: string | undefined) => {
    if (status === "loading") return null;
    const inAuthGroup = first === "(auth)";
    if (status === "anonymous" && !inAuthGroup) return "/(auth)/login";
    if (status === "authenticated" && inAuthGroup) return "/(app)";
    return null;
  };
  for (const status of statuses) {
    for (const first of segments) {
      assert.equal(sessionRedirect(status, first), today(status, first), `${status} at ${String(first)}`);
    }
  }
});

test("sessionRedirect waits while the session loads", () => {
  assert.equal(sessionRedirect("loading", undefined), null);
  assert.equal(sessionRedirect("loading", "(auth)"), null);
  assert.equal(sessionRedirect("loading", "(app)"), null);
});

test("sessionRedirect sends an anonymous user outside the auth group to sign-in", () => {
  assert.equal(sessionRedirect("anonymous", "(app)"), "/(auth)/login");
  assert.equal(sessionRedirect("anonymous", undefined), "/(auth)/login");
  assert.equal(sessionRedirect("anonymous", "(auth)"), null);
});

test("sessionRedirect sends an authenticated user inside the auth group to the app", () => {
  assert.equal(sessionRedirect("authenticated", "(auth)"), "/(app)");
  assert.equal(sessionRedirect("authenticated", "(app)"), null);
  assert.equal(sessionRedirect("authenticated", undefined), null);
});
