#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const BASELINE = path.join(HERE, "baseline.json");
const USAGE = "usage: report.mjs [--check | --write] [--json]";

export const ROOTS = ["services", "libs", "apps", "packages"];
const SKIP_DIRS = new Set(["node_modules", "dist", "build", "android", "ios", "target", "coverage"]);

export const RULES = [
  { id: "go-new-server", row: "1", file: /^services\/[^/]+\/cmd\/server\/[^/]+\.go$/, pattern: /^func newServer\(/m },
  { id: "go-h1-and-unencrypted-h2", row: "1", file: /^services\/[^/]+\/cmd\/server\/[^/]+\.go$/, pattern: /^func h1AndUnencryptedH2\(/m },
  { id: "go-healthcheck-probe", row: "1", file: /^services\/[^/]+\/cmd\/server\/[^/]+\.go$/, pattern: /^func probe\(/m },
  { id: "go-pool-in-tx", row: "3", file: /\.go$/, pattern: /^func \(p \*Pool\) InTx\(/m },
  { id: "go-membership-stale-check", row: "5", file: /\.go$/, pattern: /revision\.Removed && revision\.Revision > claims\.MembershipGeneration/ },
  { id: "go-outbox-retry-delay", row: "7", file: /\.go$/, pattern: /^func [rR]etryDelay\(/m },
  { id: "go-test-database-url", row: "8", file: /_test\.go$/, pattern: /os\.Getenv\("[A-Z][A-Z0-9_]*_TEST_DATABASE_URL"\)/ },
  { id: "go-want-reason", row: "9", file: /_test\.go$/, pattern: /^func wantReason\(/m },
  { id: "go-seal-box", row: "11", file: /\/crypto\/seal\.go$/, pattern: /^type Box struct/m },
  { id: "ts-login-register", row: "A", file: /^apps\/[^/]+\/app\/\(auth\)\/login\.tsx$/, pattern: /\bauth\.register\(/ },
  { id: "ts-refresh-client", row: "B", file: /^apps\/[^/]+\/.+\.tsx?$/, pattern: /const refreshClient = createClient\b/ },
  { id: "ts-approve-device-error", row: "E", file: /^apps\/[^/]+\/.+\.tsx?$/, pattern: /(?:const|function) approveDeviceError\b/ },
  { id: "ts-endpoints-table", row: "F", file: /^apps\/[^/]+\/app\.config\.js$/, pattern: /const ENDPOINTS\b/ },
  { id: "ts-widget-runtime", row: "H", file: /^apps\/[^/]+\/.*\/runtime\.ts$/, pattern: /\bcreateWidgetController\b/ },
  { id: "ts-minor-units-table", row: "J", file: /\.tsx?$/, pattern: /const MINOR_UNITS\b/ },
];

function walk(root, dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (e.name.startsWith(".") || SKIP_DIRS.has(e.name)) continue;
      walk(root, rel, out);
    } else if (e.isFile() && /\.(go|tsx?|js)$/.test(e.name)) {
      out.push(rel);
    }
  }
}

export function scan(root, rules = RULES) {
  const files = [];
  for (const r of ROOTS) walk(root, r, files);
  files.sort();
  const result = {};
  for (const rule of rules) result[rule.id] = [];
  for (const file of files) {
    const candidates = rules.filter((rule) => rule.file.test(file));
    if (candidates.length === 0) continue;
    const text = fs.readFileSync(path.join(root, file), "utf8");
    for (const rule of candidates) if (rule.pattern.test(text)) result[rule.id].push(file);
  }
  return result;
}

export function counts(found) {
  return Object.fromEntries(Object.entries(found).map(([id, list]) => [id, list.length]));
}

export function compare(baseline, current) {
  const grown = [];
  const shrunk = [];
  for (const [id, is] of Object.entries(current)) {
    const was = baseline[id] ?? 0;
    if (is > was) grown.push({ id, was, is });
    else if (is < was) shrunk.push({ id, was, is });
  }
  return { grown, shrunk };
}

export function lowered(baseline, current) {
  const next = {};
  for (const id of Object.keys({ ...baseline, ...current })) {
    if (!(id in current)) continue;
    next[id] = id in baseline ? Math.min(baseline[id], current[id]) : current[id];
  }
  return next;
}

export function run(argv, { root = ROOT, baselineFile = BASELINE, out = console.log, err = console.error } = {}) {
  const known = new Set(["--check", "--write", "--json"]);
  if (argv.some((a) => !known.has(a)) || (argv.includes("--check") && argv.includes("--write"))) {
    err(USAGE);
    return 2;
  }
  const found = scan(root);
  const current = counts(found);
  if (argv.includes("--json")) {
    out(JSON.stringify(found, null, 2));
    return 0;
  }
  const exists = fs.existsSync(baselineFile);
  const baseline = exists ? JSON.parse(fs.readFileSync(baselineFile, "utf8")) : {};

  if (argv.includes("--write")) {
    const next = exists ? lowered(baseline, current) : current;
    fs.writeFileSync(baselineFile, `${JSON.stringify(next, null, 2)}\n`);
    const { grown } = compare(next, current);
    for (const g of grown) err(`${g.id}: ${g.is} is above the baseline ${g.was}; the baseline only goes down`);
    out(`dup-report: baseline written (${Object.keys(next).length} rules)`);
    return grown.length ? 1 : 0;
  }

  const rows = RULES.map((r) => `${r.id.padEnd(28)} row ${r.row.padEnd(3)} ${String(current[r.id]).padStart(3)} / ${baseline[r.id] ?? 0}`);
  if (!argv.includes("--check")) {
    for (const row of rows) out(row);
    return 0;
  }
  if (!exists) {
    err(`dup-report: no baseline at ${path.relative(root, baselineFile)}; run with --write`);
    return 1;
  }
  const { grown, shrunk } = compare(baseline, current);
  for (const g of grown) {
    err(`dup-report: ${g.id} went from ${g.was} to ${g.is}`);
    for (const f of found[g.id]) err(`  ${f}`);
  }
  for (const s of shrunk) out(`dup-report: ${s.id} went down from ${s.was} to ${s.is}; lower the baseline with --write`);
  if (grown.length) return 1;
  out(`dup-report: ${RULES.length} rules within the baseline`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = run(process.argv.slice(2));
}
