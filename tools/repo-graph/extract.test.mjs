import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EXTRACT = path.join(import.meta.dirname, "extract.mjs");

const FIXTURE = {
  "go.work": "go 1.24\n\nuse (\n\t./services/zeta\n\t./services/alpha\n\t./libs/go/shared\n)\n",
  "services/zeta/go.mod": "module github.com/nnc/family-manager/services/zeta\n\ngo 1.24\n\nrequire (\n\tgithub.com/nnc/family-manager/libs/go/shared v0.0.0\n\tgithub.com/Zed/lib v1.0.0\n\tgithub.com/_under/lib v1.0.0\n\tgithub.com/zed/lib v1.0.0\n)\n",
  "services/zeta/.env.example": "DATABASE_URL=postgres://x\n",
  "services/zeta/internal/db/migrations/0002_b.sql": "create table if not exists zeta_b (id int);\nselect * from zeta_a;\n",
  "services/zeta/internal/db/migrations/0001_a.sql": "create table zeta_a (id int);\n",
  "services/alpha/go.mod": "module github.com/nnc/family-manager/services/alpha\n\ngo 1.24\n\nrequire github.com/nnc/family-manager/libs/go/shared v0.0.0\n",
  "services/alpha/.env.example": "NATS_URL=nats://x\n",
  "services/alpha/internal/db/queries/q.sql": "select * from zeta_a;\n",
  "libs/go/shared/go.mod": "module github.com/nnc/family-manager/libs/go/shared\n\ngo 1.24\n",
  "libs/proto/zeta/v1/zeta.proto": "syntax = \"proto3\";\npackage zeta.v1;\noption go_package = \"github.com/nnc/family-manager/sdk/go/zeta/v1\";\n\nservice ZetaService {\n  rpc Get(GetRequest) returns (GetResponse);\n  rpc List(ListRequest) returns (stream ListResponse);\n}\n\nmessage GetRequest {}\nmessage GetResponse {}\nmessage ListRequest {}\nmessage ListResponse {}\n",
  "libs/proto/alpha/v1/alpha.proto": "syntax = \"proto3\";\npackage alpha.v1;\n\nservice AlphaService {\n  rpc Do(DoRequest) returns (DoResponse);\n}\n\nmessage DoRequest {}\nmessage DoResponse {}\n",
  "apps/beta/package.json": JSON.stringify({ name: "@fm/app-beta", dependencies: { "react": "1", "@fm/ui": "workspace:*", "React-X": "1", "_priv": "1", "a-b": "1", "ab": "1" } }),
  "apps/Alpha/package.json": JSON.stringify({ name: "@fm/app-Alpha", dependencies: { "@fm/ui": "workspace:*", "Zlib": "1", "zlib": "1" } }),
  "packages/ui/package.json": JSON.stringify({ name: "@fm/ui", devDependencies: { "éclair": "1", "eclair": "1", "Eclair": "1" } }),
  "docker-compose.yml": "services:\n  postgres:\n    image: postgres\n  nats:\n    image: nats\n\nvolumes:\n  data:\n",
};

function makeFixture(dir, order = Object.keys(FIXTURE)) {
  for (const rel of order) {
    const p = path.join(dir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, FIXTURE[rel]);
  }
  return dir;
}

function tmp(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `repo-graph-${name}-`));
}

function run(root, extra = [], env = {}) {
  return spawnSync(process.execPath, [EXTRACT, "--root", root, ...extra], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

function extract(root, env) {
  const r = run(root, [], env);
  assert.equal(r.status, 0, r.stderr);
  return {
    json: fs.readFileSync(path.join(root, "docs/graph/graph.json"), "utf8"),
    mmd: fs.readFileSync(path.join(root, "docs/graph/graph.mmd"), "utf8"),
  };
}

function git(root, ...args) {
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args], { cwd: root, stdio: "ignore" });
}

test("two runs on the same tree are byte-identical", () => {
  const root = makeFixture(tmp("same"));
  const a = extract(root);
  const b = extract(root);
  assert.equal(a.json, b.json);
  assert.equal(a.mmd, b.mmd);
});

test("output is identical across checkout paths, file creation order and locale", () => {
  const a = extract(makeFixture(tmp("first")), { LANG: "C", LC_ALL: "C" });
  const reversed = Object.keys(FIXTURE).reverse();
  const otherRoot = makeFixture(path.join(tmp("second"), "deeper path", "worktree-x"), reversed);
  const b = extract(otherRoot, { LANG: "tr_TR.UTF-8", LC_ALL: "tr_TR.UTF-8", TZ: "Pacific/Kiritimati" });
  assert.equal(a.json, b.json);
  assert.equal(a.mmd, b.mmd);
  assert.ok(!b.json.includes(otherRoot));
  assert.ok(!b.json.includes(os.tmpdir()));
});

test("output carries no timestamps, commit stamps or absolute paths", () => {
  const root = makeFixture(tmp("stamps"));
  git(root, "init", "-q");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "one");
  const a = extract(root);
  git(root, "commit", "-q", "--allow-empty", "-m", "two");
  const b = extract(root);
  assert.equal(a.json, b.json);
  assert.doesNotMatch(a.json, /generated_at|extracted_at|"commit"|\d{4}-\d{2}-\d{2}T/);
  assert.ok(!a.json.includes(root));
});

test("key order, sort order and trailing newline are stable", () => {
  const root = makeFixture(tmp("keys"));
  const { json, mmd } = extract(root);
  assert.ok(json.endsWith("}\n") && !json.endsWith("\n\n"));
  assert.ok(mmd.endsWith("\n") && !mmd.endsWith("\n\n"));
  const g = JSON.parse(json);
  assert.deepEqual(Object.keys(g), ["version", "nodes", "edges", "dropped"]);
  const cu = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const ids = g.nodes.map((n) => n.id);
  assert.deepEqual(ids, [...ids].sort(cu));
  assert.equal(new Set(ids).size, ids.length);
  const ek = g.edges.map((e) => [e.from, e.rel, e.to]);
  assert.deepEqual(ek, [...ek].sort((a, b) => cu(a[0], b[0]) || cu(a[1], b[1]) || cu(a[2], b[2])));
  for (const n of g.nodes) {
    assert.deepEqual(Object.keys(n).slice(0, 3), ["id", "type", "props"]);
    assert.deepEqual(Object.keys(n.props), Object.keys(n.props).sort(cu));
  }
  for (const e of g.edges) assert.deepEqual(Object.keys(e).slice(0, 4), ["from", "rel", "to", "source"]);
  assert.ok(ids.indexOf("ext:React-X") < ids.indexOf("ext:_priv"));
  assert.ok(ids.indexOf("ext:_priv") < ids.indexOf("ext:a-b"));
});

test("--check passes right after a write and fails only on a real content change", () => {
  const root = makeFixture(tmp("check"));
  extract(root);
  assert.equal(run(root, ["--check"]).status, 0);

  fs.utimesSync(path.join(root, "services/zeta/go.mod"), new Date(0), new Date(0));
  assert.equal(run(root, ["--check"]).status, 0);

  const graphPath = path.join(root, "docs/graph/graph.json");
  fs.writeFileSync(graphPath, JSON.stringify(JSON.parse(fs.readFileSync(graphPath, "utf8"))));
  assert.equal(run(root, ["--check"]).status, 0);

  fs.appendFileSync(path.join(root, "services/zeta/internal/db/migrations/0002_b.sql"), "create table zeta_c (id int);\n");
  const stale = run(root, ["--check"]);
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /just graph/);
  assert.match(stale.stderr, /merge conflict/);

  extract(root);
  assert.equal(run(root, ["--check"]).status, 0);
});

test("--check flags a graph left with merge conflict markers", () => {
  const root = makeFixture(tmp("conflict"));
  const { json } = extract(root);
  fs.writeFileSync(path.join(root, "docs/graph/graph.json"), `<<<<<<< ours\n${json}=======\n${json}>>>>>>> theirs\n`);
  const r = run(root, ["--check"]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /unparseable/);
});

test("git-ignored local files do not leak into the graph", () => {
  const clean = extract(makeFixture(tmp("clean")));
  const root = makeFixture(tmp("ignored"));
  fs.writeFileSync(path.join(root, ".gitignore"), ".env\nbuild/\n");
  git(root, "init", "-q");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "init");
  fs.writeFileSync(path.join(root, "services/alpha/.env"), "POSTGRES_URL=postgres://local\n");
  fs.mkdirSync(path.join(root, "services/alpha/build"), { recursive: true });
  fs.writeFileSync(path.join(root, "services/alpha/build/x.sql"), "create table leaked (id int);\n");
  const dirty = extract(root);
  assert.equal(dirty.json, clean.json);
  assert.equal(dirty.mmd, clean.mmd);
});
