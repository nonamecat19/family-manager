import assert from "node:assert/strict";
import { test } from "node:test";

import { Code, ConnectError, createClient, createRouterTransport, type Interceptor } from "@connectrpc/connect";
import { AuthService } from "@fm/sdk/auth/v1/auth_pb";
import { FinanceService } from "@fm/sdk/finance/v1/finance_pb";
import { TasksService } from "@fm/sdk/tasks/v1/tasks_pb";

import { authInterceptor, authRecovery, scopedRecovery } from "./authRetry.ts";
import { idempotencyInterceptor } from "./idempotency.ts";

const isPublic = (service: string, method: string) => service === AuthService.typeName && method === "Login";

function server(accepted: Set<string>) {
  const seen: string[] = [];
  const applied: string[] = [];
  const keys: string[] = [];
  const check = (header: Headers) => {
    const value = header.get("Authorization") ?? "";
    seen.push(value);
    if (!accepted.has(value.replace(/^Bearer /, ""))) throw new ConnectError("expired", Code.Unauthenticated);
  };
  const routes = (interceptors: Interceptor[]) =>
    createRouterTransport(
      ({ service }) => {
        service(TasksService, {
          completeTask: (request, context) => {
            check(context.requestHeader);
            applied.push(request.taskId);
            return {};
          },
          listTasks: (_request, context) => {
            check(context.requestHeader);
            return {};
          },
        });
        service(FinanceService, {
          deleteTransaction: (request, context) => {
            check(context.requestHeader);
            keys.push(request.idempotencyKey);
            applied.push(request.transactionId);
            return {};
          },
        });
        service(AuthService, {
          login: (_request, context) => {
            seen.push(context.requestHeader.get("Authorization") ?? "");
            throw new ConnectError("no", Code.Unauthenticated);
          },
        });
      },
      { transport: { interceptors } },
    );
  return { seen, applied, keys, routes };
}

function refresher(next: (string | null)[]) {
  const calls: string[] = [];
  const refresh = async (rejected: string) => {
    calls.push(rejected);
    return next.length > 0 ? (next.shift() ?? null) : null;
  };
  return { calls, refresh };
}

test("a call rejected as unauthenticated is retried once with the refreshed token", async () => {
  const { seen, applied, routes } = server(new Set(["fresh"]));
  const { calls, refresh } = refresher(["fresh"]);
  const transport = routes([authInterceptor(isPublic, async () => "stale", authRecovery(refresh))]);
  const tasks = createClient(TasksService, transport);

  await tasks.completeTask({ taskId: "t1" });

  assert.deepEqual(calls, ["stale"]);
  assert.deepEqual(seen, ["Bearer stale", "Bearer fresh"]);
  assert.deepEqual(applied, ["t1"]);
});

test("no retry when the refresh ends the session or returns the same token", async () => {
  for (const next of [null, "stale"]) {
    const { seen, routes } = server(new Set());
    const { refresh } = refresher([next]);
    const tasks = createClient(TasksService, routes([authInterceptor(isPublic, async () => "stale", authRecovery(refresh))]));

    await assert.rejects(tasks.completeTask({ taskId: "t1" }), (error) => ConnectError.from(error).code === Code.Unauthenticated);
    assert.equal(seen.length, 1);
  }
});

test("a refresh that throws rethrows the original rejection", async () => {
  const { seen, routes } = server(new Set());
  const recovery = authRecovery(async () => {
    throw new Error("offline");
  });
  const tasks = createClient(TasksService, routes([authInterceptor(isPublic, async () => "stale", recovery)]));

  await assert.rejects(tasks.completeTask({ taskId: "t1" }), (error) => ConnectError.from(error).code === Code.Unauthenticated);
  assert.equal(seen.length, 1);
});

test("public procedures and calls without a token are never retried", async () => {
  const { seen, routes } = server(new Set());
  const { calls, refresh } = refresher(["fresh", "fresh"]);
  const recovery = authRecovery(refresh);
  const auth = createClient(AuthService, routes([authInterceptor(isPublic, async () => "stale", recovery)]));
  const anonymous = createClient(TasksService, routes([authInterceptor(isPublic, async () => null, recovery)]));

  await assert.rejects(auth.login({ email: "a@example.test", password: "x" }));
  await assert.rejects(anonymous.listTasks({}));

  assert.deepEqual(calls, []);
  assert.deepEqual(seen, ["", ""]);
});

test("other codes are not retried", async () => {
  const { calls, refresh } = refresher(["fresh"]);
  const wrapped = createRouterTransport(({ service }) => {
    service(TasksService, {
      completeTask: () => {
        throw new ConnectError("no", Code.PermissionDenied);
      },
    });
  }, { transport: { interceptors: [authInterceptor(isPublic, async () => "stale", authRecovery(refresh))] } });

  await assert.rejects(createClient(TasksService, wrapped).completeTask({ taskId: "t1" }), (error) => ConnectError.from(error).code === Code.PermissionDenied);
  assert.deepEqual(calls, []);
});

test("a write retried after a rejection is applied once", async () => {
  const { applied, keys, routes } = server(new Set(["fresh"]));
  const { refresh } = refresher(["fresh"]);
  const finance = createClient(
    FinanceService,
    routes([authInterceptor(isPublic, async () => "stale", authRecovery(refresh)), idempotencyInterceptor()]),
  );

  await finance.deleteTransaction({ transactionId: "x1" });

  assert.deepEqual(applied, ["x1"]);
  assert.equal(keys.length, 1);
  assert.notEqual(keys[0], "");
});

test("concurrent rejections of one token share a single refresh", async () => {
  const { applied, routes } = server(new Set(["fresh"]));
  let release: (token: string) => void = () => {};
  let refreshes = 0;
  const recovery = authRecovery(() => {
    refreshes++;
    return new Promise<string>((resolve) => {
      release = resolve;
    });
  });
  const tasks = createClient(TasksService, routes([authInterceptor(isPublic, async () => "stale", recovery)]));

  const done = Promise.all([tasks.completeTask({ taskId: "a" }), tasks.completeTask({ taskId: "b" }), tasks.completeTask({ taskId: "c" })]);
  await new Promise((resolve) => setTimeout(resolve, 10));
  release("fresh");
  await done;

  assert.equal(refreshes, 1);
  assert.deepEqual([...applied].sort(), ["a", "b", "c"]);
});

test("a retried call that is rejected again is not retried a second time", async () => {
  const { seen, routes } = server(new Set());
  const { calls, refresh } = refresher(["fresh", "fresher"]);
  const tasks = createClient(TasksService, routes([authInterceptor(isPublic, async () => "stale", authRecovery(refresh))]));

  await assert.rejects(tasks.completeTask({ taskId: "t1" }), (error) => ConnectError.from(error).code === Code.Unauthenticated);

  assert.deepEqual(seen, ["Bearer stale", "Bearer fresh"]);
  assert.deepEqual(calls, ["stale"]);
});

test("a server that keeps refusing refreshed tokens does not get one refresh per call", async () => {
  const { routes } = server(new Set());
  const { calls, refresh } = refresher(["fresh", "fresher", "freshest"]);
  let current = "stale";
  const recovery = authRecovery(async (rejected) => {
    const token = await refresh(rejected);
    if (token) current = token;
    return token;
  });
  const tasks = createClient(TasksService, routes([authInterceptor(isPublic, async () => current, recovery)]));

  for (let i = 0; i < 4; i++) {
    await assert.rejects(tasks.completeTask({ taskId: `t${i}` }));
  }

  assert.deepEqual(calls, ["stale"]);
});

test("the same rejected token is refreshed at most once", async () => {
  const { refresh, calls } = refresher(["fresh", "fresher"]);
  const recovery = authRecovery(refresh);

  assert.equal(await recovery.refreshFor("stale"), "fresh");
  assert.equal(await recovery.refreshFor("stale"), "fresh");
  assert.deepEqual(calls, ["stale"]);
});

test("a scoped client drops a refreshed token for another member, family or a closed scope", async () => {
  const claimsOf = (token: string) => {
    const [userId, familyId] = token.split(":");
    return userId && familyId ? { userId, familyId } : null;
  };
  const scope = { userId: "u1", familyId: "f1" };
  for (const [fresh, closed, expected] of [
    ["u1:f1:new", false, "u1:f1:new"],
    ["u2:f1:new", false, null],
    ["u1:f2:new", false, null],
    ["u1:f1:new", true, null],
    ["garbage", false, null],
  ] as const) {
    const recovery = scopedRecovery(authRecovery(async () => fresh), claimsOf, scope, () => closed);
    assert.equal(await recovery.refreshFor("u1:f1:old"), expected);
  }
});

test("errors carry no token text", async () => {
  const { routes } = server(new Set());
  const { refresh } = refresher(["fresh-secret-token"]);
  const tasks = createClient(TasksService, routes([authInterceptor(isPublic, async () => "stale-secret-token", authRecovery(refresh))]));

  const error = await tasks.completeTask({ taskId: "t1" }).catch((e: unknown) => ConnectError.from(e));

  assert.ok(error instanceof ConnectError);
  assert.doesNotMatch(`${error.message} ${error.rawMessage} ${JSON.stringify(error.details)}`, /secret-token/);
});

test("clients from createClients refresh once after a rejection and send the write once more", async () => {
  await import("./services/finance.ts");
  const { createClients } = await import("./client.ts");
  const sent: { auth: string | null; key: string }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (_url: string | URL | Request, init?: RequestInit) => {
    const auth = new Headers(init?.headers).get("Authorization");
    const body = typeof init?.body === "string" ? init.body : new TextDecoder().decode(init?.body as Uint8Array);
    sent.push({ auth, key: JSON.parse(body).idempotencyKey });
    if (auth !== "Bearer fresh") {
      return new Response(JSON.stringify({ code: "unauthenticated", message: "expired" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const clients = createClients({
      baseUrl: "http://api.test",
      getAccessToken: async () => "stale",
      authRecovery: authRecovery(async () => "fresh"),
    });
    await clients.finance.deleteTransaction({ transactionId: "x1" });
  } finally {
    globalThis.fetch = original;
  }

  assert.deepEqual(
    sent.map((entry) => entry.auth),
    ["Bearer stale", "Bearer fresh"],
  );
  assert.ok(sent.every((entry) => typeof entry.key === "string" && entry.key !== ""));
});
