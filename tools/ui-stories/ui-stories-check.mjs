#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

import { check } from "./lib.mjs";

const USAGE = "usage: ui-stories-check";

export function run(argv, { root, out = console.log, err = console.error, findings = check(root) }) {
  if (argv.length > 0) {
    err(USAGE);
    return 2;
  }
  for (const f of findings) err(`${f.key}: ${f.rule} ${f.detail}`);
  out(`${findings.length} finding(s)`);
  return findings.length === 0 ? 0 : 1;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === import.meta.filename) {
  try {
    process.exitCode = run(process.argv.slice(2), { root: path.resolve(import.meta.dirname, "../..") });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
