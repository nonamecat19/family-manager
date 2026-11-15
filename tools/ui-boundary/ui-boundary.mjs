#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

import { scan, targetDir, TARGETS } from "./lib.mjs";

const USAGE = "usage: ui-boundary [app] [path]";

function resolvePath(root, target, given) {
  const base = targetDir(root, target);
  const candidates = [path.resolve(root, given), path.resolve(base, given)];
  const found = candidates.find((c) => (c === base || c.startsWith(base + path.sep)) && fs.existsSync(c));
  if (!found) throw new Error(`${given} is not a path inside ${path.relative(root, base)}`);
  return found;
}

export function run(argv, { root, out = console.log, err = console.error }) {
  const [target, only, ...rest] = argv;
  if (rest.length > 0 || argv.some((a) => a.startsWith("--"))) {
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
    for (const v of violations) err(`${v.file}:${v.line} ${v.rule} ${v.detail}`);
    if (violations.length > 0) failed = true;
    out(`${name}: ${violations.length} violation(s) in ${files} file(s)`);
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === import.meta.filename) {
  try {
    process.exitCode = run(process.argv.slice(2), { root: path.resolve(import.meta.dirname, "../..") });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
