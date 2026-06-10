#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

import { compare, count, scan, targetDir, TARGETS } from "./lib.mjs";

const USAGE = "usage: ui-boundary [--update | --init] [app] [path]";

function resolvePath(root, target, given) {
  const base = targetDir(root, target);
  const candidates = [path.resolve(root, given), path.resolve(base, given)];
  const found = candidates.find((c) => (c === base || c.startsWith(base + path.sep)) && fs.existsSync(c));
  if (!found) throw new Error(`${given} is not a path inside ${path.relative(root, base)}`);
  return found;
}

function total(counts) {
  return Object.values(counts).reduce((sum, rules) => sum + Object.values(rules).reduce((a, b) => a + b, 0), 0);
}

export function run(argv, { root, baselines, out = console.log, err = console.error }) {
  const flags = argv.filter((a) => a.startsWith("--"));
  const args = argv.filter((a) => !a.startsWith("--"));
  const update = flags.includes("--update");
  const init = flags.includes("--init");
  const [target, only, ...rest] = args;

  if (rest.length > 0 || flags.some((f) => f !== "--update" && f !== "--init") || (update && init) || (only && flags.length)) {
    err(USAGE);
    return 2;
  }
  if (target && !TARGETS.includes(target)) {
    err(`unknown app "${target}"; expected one of ${TARGETS.join(", ")}`);
    return 2;
  }

  if (only) {
    const { files, violations } = scan(root, target, resolvePath(root, target, only));
    if (files === 0) {
      err(`no source files under ${only}`);
      return 2;
    }
    for (const v of violations) err(`${v.file}:${v.line} ${v.rule} ${v.detail}`);
    out(`${target} ${only}: ${violations.length} violation(s) in ${files} file(s)`);
    return violations.length === 0 ? 0 : 1;
  }

  let failed = false;
  for (const name of target ? [target] : TARGETS) {
    const { files, violations } = scan(root, name);
    if (files === 0) {
      err(`${name}: no source files found`);
      failed = true;
      continue;
    }
    const current = count(violations);
    const file = path.join(baselines, `${name}.json`);
    const exists = fs.existsSync(file);

    if (init) {
      if (!exists && violations.length > 0) {
        fs.mkdirSync(baselines, { recursive: true });
        fs.writeFileSync(file, `${JSON.stringify(current, null, 2)}\n`);
        out(`${name}: baseline written with ${violations.length} violation(s)`);
      }
      continue;
    }

    const baseline = exists ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
    const { grown, shrunk } = compare(baseline, current);

    if (grown.length > 0) {
      failed = true;
      for (const g of grown) {
        err(`${name}: ${g.file} ${g.rule} went from ${g.was} to ${g.is}`);
        for (const v of violations.filter((x) => x.key === g.file && x.rule === g.rule)) {
          err(`  ${v.file}:${v.line} ${v.detail}`);
        }
      }
    } else if (shrunk.length > 0) {
      if (update) {
        if (violations.length === 0) fs.rmSync(file);
        else fs.writeFileSync(file, `${JSON.stringify(current, null, 2)}\n`);
      } else {
        failed = true;
        err(`${name}: the baseline is higher than the code; run "just ui-boundary --update ${name}" and commit it`);
        for (const s of shrunk) err(`  ${s.file} ${s.rule} ${s.was} -> ${s.is}`);
      }
    }
    out(`${name}: ${violations.length} violation(s), baseline ${update && grown.length === 0 ? total(current) : total(baseline)}`);
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === import.meta.filename) {
  try {
    process.exitCode = run(process.argv.slice(2), {
      root: path.resolve(import.meta.dirname, "../.."),
      baselines: path.join(import.meta.dirname, "baseline"),
    });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
