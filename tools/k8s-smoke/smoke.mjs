#!/usr/bin/env node

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { eventually, kubectl, request, rpc, sleep, succeeds } from "./lib.mjs";

const run = randomBytes(6).toString("hex");
const step = (name) => console.log(`k8s-smoke: ${name}`);
const hosts = ["auth", "family", "finance", "recipes", "notes", "notifications", "tasks", "capture"];

step("every public host answers through Caddy and hides its metrics");
for (const host of hosts) {
  const health = host === "notes" ? "/actuator/health/readiness" : "/readyz";
  await eventually(`${host} ready`, async () => (await request(host, health)).status === 200);
  assert.equal((await request(host, "/metrics")).status, 404, `${host} exposes /metrics`);
  assert.equal((await request(host, "/actuator/prometheus")).status, 404, `${host} exposes /actuator/prometheus`);
}

step("only Caddy is exposed, on 80 and 443");
const services = JSON.parse(kubectl(["get", "services", "-o", "json"])).items;
for (const service of services) {
  if (service.metadata.name === "caddy") {
    assert.deepEqual(service.spec.ports.map((p) => p.port).sort((a, b) => a - b), [80, 443]);
  } else {
    assert.equal(service.spec.type, "ClusterIP", `${service.metadata.name} is not cluster-internal`);
  }
}

step("register, sign in and create a family");
const email = `smoke-${run}@example.test`;
const password = `Pw-${randomBytes(18).toString("base64url")}`;
await rpc("auth", "Register", { email, password, name: "Smoke" });
let session = await rpc("auth", "Login", { email, password });
const { family } = await rpc("family", "CreateFamily", { name: `Smoke ${run}` }, session.accessToken);
assert.ok(family.id);
session = await rpc("auth", "Refresh", { refreshToken: session.refreshToken });
const token = session.accessToken;

step("write a note, a task, a transaction and a recipe");
const { notebook } = await rpc("notes", "CreateNotebook", { name: "Smoke" }, token);
const { note } = await rpc("notes", "CreateNote", { notebookId: notebook.id, title: `note ${run}` }, token);
await rpc("tasks", "GetFamilySettings", {}, token);
const { task } = await rpc("tasks", "CreateTask", { title: `task ${run}` }, token);
await rpc(
  "finance",
  "BootstrapHousehold",
  { baseCurrencyCode: "UAH", timezone: "Europe/Kyiv", idempotencyKey: `household-${run}` },
  token,
);
const { account } = await rpc(
  "finance",
  "CreateAccount",
  {
    name: "Cash",
    kind: "ACCOUNT_KIND_CASH",
    visibility: "ACCOUNT_VISIBILITY_SHARED",
    currencyCode: "UAH",
    idempotencyKey: `account-${run}`,
  },
  token,
);
const { group } = await rpc(
  "finance",
  "CreateCategoryGroup",
  { name: `Food ${run}`, kind: "TRANSACTION_KIND_EXPENSE", idempotencyKey: `group-${run}` },
  token,
);
const { category } = await rpc(
  "finance",
  "CreateCategory",
  { groupId: group.id, name: "Bread", kind: "TRANSACTION_KIND_EXPENSE", idempotencyKey: `category-${run}` },
  token,
);
const { transaction } = await rpc(
  "finance",
  "CreateTransaction",
  {
    type: "TRANSACTION_TYPE_EXPENSE",
    accountId: account.id,
    categoryId: category.id,
    amount: { amountMinor: "1234", currencyCode: "UAH" },
    occurredOn: new Date().toISOString().slice(0, 10),
    idempotencyKey: `transaction-${run}`,
  },
  token,
);
const { recipe } = await rpc("recipes", "CreateRecipe", { title: `recipe ${run}`, servings: 2 }, token);
assert.ok(note.id && task.id && transaction.id && recipe.id);

step("an event published by family is consumed by finance");
await eventually("finance consumed the member event", () => {
  const raw = kubectl(["exec", "statefulset/nats", "--", "wget", "-qO-", "http://127.0.0.1:8222/jsz?consumers=true"]);
  const consumers = JSON.parse(raw)
    .account_details.flatMap((a) => a.stream_detail ?? [])
    .flatMap((s) => s.consumer_detail ?? []);
  const joined = consumers.find((c) => c.name === "finance-members-joined");
  return Boolean(joined && joined.delivered.consumer_seq > 0 && joined.num_pending === 0 && joined.num_ack_pending === 0);
});

step("network policy blocks what no rule allows");
const image = JSON.parse(kubectl(["get", "statefulset", "postgres", "-o", "json"])).spec.template.spec.containers[0].image;
const probe = (name, labels) => ({
  apiVersion: "v1",
  kind: "Pod",
  metadata: { name, labels },
  spec: {
    automountServiceAccountToken: false,
    enableServiceLinks: false,
    terminationGracePeriodSeconds: 0,
    securityContext: { runAsNonRoot: true, runAsUser: 70, seccompProfile: { type: "RuntimeDefault" } },
    containers: [
      {
        name: "probe",
        image,
        command: ["sleep", "900"],
        readinessProbe: { exec: { command: ["false"] } },
        securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ["ALL"] } },
      },
    ],
  },
});
const stranger = `smoke-stranger-${run}`;
const lookalike = `smoke-finance-${run}`;
const connects = (pod, host, port) => succeeds(["exec", pod, "--", "nc", "-z", "-w", "4", host, String(port)]);
try {
  kubectl(["apply", "-f", "-"], { input: JSON.stringify(probe(stranger, { "app.kubernetes.io/name": "smoke" })) });
  kubectl(["apply", "-f", "-"], {
    input: JSON.stringify(
      probe(lookalike, { "app.kubernetes.io/name": "finance", "app.kubernetes.io/component": "service" }),
    ),
  });
  kubectl(["wait", "--for=jsonpath={.status.phase}=Running", `pod/${stranger}`, `pod/${lookalike}`, "--timeout=120s"]);
  await eventually("the allowed path works from a pod labelled as finance", () => connects(lookalike, "postgres", 5432));
  await sleep(3000);
  assert.ok(connects(lookalike, "auth", 8080), "finance cannot reach auth:8080");
  assert.ok(!connects(lookalike, "family", 9090), "finance reached family:9090");
  assert.ok(succeeds(["exec", stranger, "--", "getent", "hosts", "postgres"]), "DNS does not resolve for a stranger");
  for (const [host, port] of [["postgres", 5432], ["nats", 4222], ["family", 9090], ["auth", 8080]]) {
    assert.ok(!connects(stranger, host, port), `an unlabelled pod reached ${host}:${port}`);
  }
} finally {
  succeeds(["delete", "pod", stranger, lookalike, "--ignore-not-found", "--wait=false"]);
}

step("data survives deleting the Postgres pod");
kubectl(["delete", "pod", "postgres-0", "--wait=true", "--timeout=180s"]);
kubectl(["rollout", "status", "statefulset/postgres", "--timeout=300s"]);
await eventually("the note is still there", async () => {
  const got = await rpc("notes", "GetNote", { noteId: note.id }, token);
  return got.note.title === `note ${run}`;
});
await eventually("the transaction is still there", async () => {
  const got = await rpc("finance", "GetTransaction", { transactionId: transaction.id }, token);
  return got.transaction.id === transaction.id;
});

step("a release with a missing image never replaces the running one");
const before = kubectl(["get", "deployment", "finance", "-o", "jsonpath={.spec.template.spec.containers[0].image}"]);
try {
  kubectl(["set", "image", "deployment/finance", "finance=ghcr.io/nonamecat19/family-manager/finance:does-not-exist"]);
  assert.ok(!succeeds(["rollout", "status", "deployment/finance", "--timeout=30s"]), "a missing image rolled out");
  const listed = await rpc("finance", "ListAccounts", {}, token);
  assert.ok(listed.shared.some((a) => a.id === account.id), "finance stopped serving during a bad release");
} finally {
  kubectl(["set", "image", "deployment/finance", `finance=${before}`]);
  kubectl(["rollout", "status", "deployment/finance", "--timeout=180s"]);
}

console.log("k8s-smoke: ok");
