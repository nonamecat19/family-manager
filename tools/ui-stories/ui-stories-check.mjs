#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

import { check, compare, count } from "./lib.mjs";

const USAGE = "usage: ui-stories-check [--update | --init]";

function total(counts) {
  return Object.values(counts).reduce((sum, rules) => sum + Object.values(rules).reduce((a, b) => a + b, 0), 0);
}

export function run(argv, { root, baseline, out = console.log, err = console.error, findings = check(root) }) {
  const flags = argv.filter((a) => a.startsWith("--"));
  const update = flags.includes("--update");
  const init = flags.includes("--init");
  if (argv.length !== flags.length || flags.length > 1 || flags.some((f) => f !== "--update" && f !== "--init")) {
    err(USAGE);
    return 2;
  }

  const current = count(findings);
  const exists = fs.existsSync(baseline);
  const write = () => fs.writeFileSync(baseline, `${JSON.stringify(current, null, 2)}\n`);

  if (init) {
    if (exists) {
      err("a baseline already exists; it can only shrink, use --update");
      return 1;
    }
    if (findings.length > 0) write();
    out(`${findings.length} finding(s) recorded`);
    return 0;
  }

  const recorded = exists ? JSON.parse(fs.readFileSync(baseline, "utf8")) : {};
  const { grown, shrunk } = compare(recorded, current);
  if (grown.length > 0) {
    for (const g of grown) {
      err(`${g.key}: ${g.rule} went from ${g.was} to ${g.is}`);
      for (const f of findings.filter((x) => x.key === g.key && x.rule === g.rule)) err(`  ${f.detail}`);
    }
    out(`${findings.length} finding(s), baseline ${total(recorded)}`);
    return 1;
  }
  if (shrunk.length > 0) {
    if (update) {
      if (findings.length === 0) fs.rmSync(baseline);
      else write();
    } else {
      err('the baseline is higher than the code; run "just ui-stories-check --update" and commit it');
      for (const s of shrunk) err(`  ${s.key} ${s.rule} ${s.was} -> ${s.is}`);
      out(`${findings.length} finding(s), baseline ${total(recorded)}`);
      return 1;
    }
  }
  out(`${findings.length} finding(s), baseline ${update ? total(current) : total(recorded)}`);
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
