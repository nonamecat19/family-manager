import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { compare, counts, lowered, RULES, run, scan } from "./report.mjs";

const roots = [];
test.after(() => {
  for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

function repo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dup-report-"));
  roots.push(root);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

function capture() {
  const lines = { out: [], err: [] };
  return { lines, out: (l) => lines.out.push(l), err: (l) => lines.err.push(l) };
}

const MAIN = "package main\n\nfunc newServer(port string) {}\n\nfunc h1AndUnencryptedH2() {}\n\nfunc probe() error { return nil }\n";

test("every rule has a unique id, a row and both regular expressions", () => {
  const ids = RULES.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const r of RULES) {
    assert.ok(r.row, r.id);
    assert.ok(r.file instanceof RegExp && r.pattern instanceof RegExp, r.id);
  }
});

test("server helpers count only under services/*/cmd/server", () => {
  const root = repo({
    "services/a/cmd/server/main.go": MAIN,
    "services/b/cmd/server/main.go": MAIN,
    "services/b/internal/x/main.go": MAIN,
    "libs/go/x/main.go": MAIN,
  });
  const c = counts(scan(root));
  assert.equal(c["go-new-server"], 2);
  assert.equal(c["go-h1-and-unencrypted-h2"], 2);
  assert.equal(c["go-healthcheck-probe"], 2);
});

test("Go rules match definitions, not calls", () => {
  const root = repo({
    "services/a/internal/store/tx.go": "func (p *Pool) InTx(ctx context.Context) error {}\n",
    "services/b/internal/store/tx.go": "\terr := p.InTx(ctx, fn)\n",
    "services/a/internal/outbox/worker.go": "func retryDelay(attempts int64) time.Duration {}\n",
    "services/n/internal/outbox/relay.go": "func RetryDelay(attempts int32) time.Duration {}\n",
    "services/c/internal/outbox/relay.go": "\tdelay := retryDelay(row.Attempts)\n",
    "services/a/internal/handler/reasons_test.go": "func wantReason(t *testing.T) {}\n",
    "services/b/internal/handler/x_test.go": "\twantReason(t, err)\n",
    "services/a/internal/crypto/seal.go": "type Box struct{}\n",
    "services/b/internal/other/seal.go": "type Box struct{}\n",
  });
  const c = counts(scan(root));
  assert.equal(c["go-pool-in-tx"], 1);
  assert.equal(c["go-outbox-retry-delay"], 2);
  assert.equal(c["go-want-reason"], 1);
  assert.equal(c["go-seal-box"], 1);
});

test("the stale-membership check and test database variables are found", () => {
  const root = repo({
    "services/a/internal/handler/handler.go": "if err == nil && revision.Removed && revision.Revision > claims.MembershipGeneration {\n",
    "services/a/internal/store/tx_test.go": 'url := os.Getenv("A_TEST_DATABASE_URL")\n',
    "services/a/internal/store/tx.go": 'url := os.Getenv("A_TEST_DATABASE_URL")\n',
    "services/b/internal/store/x_test.go": 'url := os.Getenv(name)\n',
  });
  const c = counts(scan(root));
  assert.equal(c["go-membership-stale-check"], 1);
  assert.equal(c["go-test-database-url"], 1);
});

test("TypeScript rules count app copies only where the brief locates them", () => {
  const root = repo({
    "apps/a/app/_layout.tsx": "const refreshClient = createClient(transport);\n",
    "apps/b/app/_layout.tsx": "import { refreshClient } from './x';\n",
    "apps/a/app/(auth)/login.tsx": "await auth.register({ email });\n",
    "apps/a/app/(app)/login.tsx": "await auth.register({ email });\n",
    "apps/a/app/(app)/approve-device.tsx": "const approveDeviceError = (e) => '';\n",
    "apps/b/app/(app)/approve-device.tsx": "function approveDeviceError(e, t) {}\n",
    "apps/a/app.config.js": "const ENDPOINTS = {};\n",
    "apps/a/components/widgets/runtime.ts": "createWidgetController({});\n",
    "packages/widgets/src/controller.ts": "export function createWidgetController() {}\n",
    "packages/api/src/money.ts": "const MINOR_UNITS: Record<string, number> = {};\n",
    "apps/a/node_modules/x/money.ts": "const MINOR_UNITS = {};\n",
    "apps/a/.expo/money.ts": "const MINOR_UNITS = {};\n",
  });
  const c = counts(scan(root));
  assert.equal(c["ts-refresh-client"], 1);
  assert.equal(c["ts-login-register"], 1);
  assert.equal(c["ts-approve-device-error"], 2);
  assert.equal(c["ts-endpoints-table"], 1);
  assert.equal(c["ts-widget-runtime"], 1);
  assert.equal(c["ts-minor-units-table"], 1);
});

test("compare reports growth and shrinkage, lowered never raises", () => {
  assert.deepEqual(compare({ a: 2, b: 2 }, { a: 3, b: 1, c: 0 }), {
    grown: [{ id: "a", was: 2, is: 3 }],
    shrunk: [{ id: "b", was: 2, is: 1 }],
  });
  assert.deepEqual(compare({}, { a: 1 }).grown, [{ id: "a", was: 0, is: 1 }]);
  assert.deepEqual(lowered({ a: 2, b: 2, gone: 4 }, { a: 3, b: 1, c: 5 }), { a: 2, b: 1, c: 5 });
});

test("--check fails when a copy is added and passes at the baseline", () => {
  const root = repo({ "services/a/cmd/server/main.go": MAIN });
  const baselineFile = path.join(root, "baseline.json");
  const io = capture();
  assert.equal(run(["--check"], { root, baselineFile, ...io }), 1);
  assert.match(io.lines.err.join("\n"), /no baseline/);

  assert.equal(run(["--write"], { root, baselineFile, ...capture() }), 0);
  assert.equal(JSON.parse(fs.readFileSync(baselineFile, "utf8"))["go-new-server"], 1);
  assert.equal(run(["--check"], { root, baselineFile, ...capture() }), 0);

  fs.mkdirSync(path.join(root, "services/b/cmd/server"), { recursive: true });
  fs.writeFileSync(path.join(root, "services/b/cmd/server/main.go"), MAIN);
  const grown = capture();
  assert.equal(run(["--check"], { root, baselineFile, ...grown }), 1);
  assert.match(grown.lines.err.join("\n"), /go-new-server went from 1 to 2/);
  assert.match(grown.lines.err.join("\n"), /services\/b\/cmd\/server\/main\.go/);
});

test("--write lowers the baseline and refuses to raise it", () => {
  const root = repo({ "services/a/cmd/server/main.go": MAIN, "services/b/cmd/server/main.go": MAIN });
  const baselineFile = path.join(root, "baseline.json");
  run(["--write"], { root, baselineFile, ...capture() });
  fs.rmSync(path.join(root, "services/b"), { recursive: true });
  assert.equal(run(["--write"], { root, baselineFile, ...capture() }), 0);
  assert.equal(JSON.parse(fs.readFileSync(baselineFile, "utf8"))["go-new-server"], 1);

  fs.mkdirSync(path.join(root, "services/c/cmd/server"), { recursive: true });
  fs.writeFileSync(path.join(root, "services/c/cmd/server/main.go"), MAIN);
  fs.mkdirSync(path.join(root, "services/d/cmd/server"), { recursive: true });
  fs.writeFileSync(path.join(root, "services/d/cmd/server/main.go"), MAIN);
  const io = capture();
  assert.equal(run(["--write"], { root, baselineFile, ...io }), 1);
  assert.equal(JSON.parse(fs.readFileSync(baselineFile, "utf8"))["go-new-server"], 1);
  assert.match(io.lines.err.join("\n"), /only goes down/);
});

test("unknown flags and --check with --write are usage errors", () => {
  const root = repo({});
  assert.equal(run(["--nope"], { root, baselineFile: path.join(root, "b.json"), ...capture() }), 2);
  assert.equal(run(["--check", "--write"], { root, baselineFile: path.join(root, "b.json"), ...capture() }), 2);
});

test("the committed baseline matches the tree", () => {
  assert.equal(run(["--check"], { ...capture() }), 0);
});
