#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

import { check, compare, identity } from "./lib.mjs";
import { TARGETS } from "./targets.mjs";

const USAGE = "usage: i18n-check [--update | --init] | i18n-check <target>";

export function run(argv, { root, baseline, out = console.log, err = console.error }) {
  const flags = argv.filter((a) => a.startsWith("--"));
  const args = argv.filter((a) => !a.startsWith("--"));
  const update = flags.includes("--update");
  const init = flags.includes("--init");
  const [target, ...rest] = args;

  if (rest.length > 0 || flags.length > 1 || (flags.length === 1 && !update && !init) || (target && flags.length)) {
    err(USAGE);
    return 2;
  }

  const show = (f) => err(`${f.file}:${f.line} ${f.rule} ${f.detail}`);

  if (target) {
    if (!Object.hasOwn(TARGETS, target)) {
      err(`unknown target "${target}"; expected one of ${Object.keys(TARGETS).join(", ")}`);
      return 2;
    }
    const findings = check(root, target);
    findings.forEach(show);
    out(`${target}: ${findings.length} finding(s)`);
    return findings.length === 0 ? 0 : 1;
  }

  const found = Object.fromEntries(Object.keys(TARGETS).map((name) => [name, check(root, name)]));
  const current = Object.fromEntries(
    Object.entries(found)
      .filter(([, list]) => list.length > 0)
      .map(([name, list]) => [name, list.map(identity).sort()]),
  );
  const serialized = `${JSON.stringify(current, null, 2)}\n`;
  const exists = fs.existsSync(baseline);

  if (init) {
    if (exists) {
      err("a baseline already exists; it can only shrink, use --update");
      return 1;
    }
    if (Object.keys(current).length > 0) fs.writeFileSync(baseline, serialized);
    for (const [name, list] of Object.entries(found)) out(`${name}: ${list.length} finding(s)`);
    return 0;
  }

  const recorded = exists ? JSON.parse(fs.readFileSync(baseline, "utf8")) : {};
  let grew = false;
  let stale = false;
  for (const [name, list] of Object.entries(found)) {
    const { grown, shrunk } = compare(recorded[name] ?? [], current[name] ?? []);
    const added = new Set(grown);
    if (grown.length > 0) {
      grew = true;
      err(`${name}: ${grown.length} new finding(s); every occurrence of a new finding is listed`);
      list.filter((f) => added.has(identity(f))).forEach(show);
    }
    if (shrunk.length > 0 && !update) {
      stale = true;
      err(`${name}: ${shrunk.length} baseline entr(ies) no longer occur`);
      shrunk.forEach((id) => err(`  ${id}`));
    }
    out(`${name}: ${list.length} finding(s), baseline ${(recorded[name] ?? []).length}`);
  }

  if (grew) return 1;
  if (update) {
    if (Object.keys(current).length > 0) fs.writeFileSync(baseline, serialized);
    else if (exists) fs.rmSync(baseline);
    return 0;
  }
  if (stale) {
    err('the baseline is higher than the code; run "just i18n-check --update" and commit it');
    return 1;
  }
  return 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === import.meta.filename) {
  try {
    process.exitCode = run(process.argv.slice(2), {
      root: path.resolve(import.meta.dirname, "../.."),
      baseline: path.join(import.meta.dirname, "baseline.json"),
    });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
