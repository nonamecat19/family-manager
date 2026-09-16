#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { grepFor, loadContext, plan, storyIds } from "./plan.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");

function git(...args) {
  const result = spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

function tryGit(...args) {
  try { return git(...args).trim(); } catch { return null; }
}

function usage(message) {
  if (message) console.error(message);
  console.error("usage: affected.mjs [base] [--all] [--plan] [--no-cache]");
  process.exit(2);
}

function parseArgs(argv) {
  const options = { base: null, all: false, planOnly: false, noCache: false };
  for (const arg of argv) {
    if (arg === "--all") options.all = true;
    else if (arg === "--plan") options.planOnly = true;
    else if (arg === "--no-cache") options.noCache = true;
    else if (arg.startsWith("-")) usage(`unknown option ${arg}`);
    else if (options.base === null) options.base = arg;
    else usage(`unexpected argument ${arg}`);
  }
  return options;
}

function resolveBase(requested) {
  if (requested) {
    const sha = tryGit("rev-parse", "--verify", "--quiet", `${requested}^{commit}`);
    if (!sha) usage(`cannot resolve base ${requested}`);
    return sha;
  }
  for (const ref of ["master", "origin/master"]) {
    const sha = tryGit("merge-base", "HEAD", ref);
    if (sha) return sha;
  }
  usage("no merge-base with master or origin/master; pass a base sha");
}

function changedFiles(base) {
  const diff = git("diff", "--name-only", "--no-renames", "-z", base).split("\0");
  const untracked = git("ls-files", "--others", "--exclude-standard", "-z").split("\0");
  return [...new Set([...diff, ...untracked].filter(Boolean))].sort();
}

function run(name, command, args, results) {
  console.log(`\n=== ${name}: ${[command, ...args].join(" ")}`);
  const started = Date.now();
  const result = spawnSync(command, args, { cwd: ROOT, stdio: "inherit", env: process.env });
  const seconds = (Date.now() - started) / 1000;
  const ok = result.status === 0;
  console.log(`=== ${name}: ${ok ? "pass" : `FAIL (exit ${result.status ?? result.signal})`} in ${seconds.toFixed(1)} s`);
  results.push({ name, ok, seconds });
  return ok;
}

function toolTests(dirs) {
  const steps = [];
  for (const dir of dirs) {
    const absolute = path.join(ROOT, dir);
    if (!fs.existsSync(absolute)) continue;
    const tests = fs.readdirSync(absolute).filter((name) => name.endsWith(".test.mjs")).map((name) => `${dir}/${name}`);
    if (tests.length) steps.push([`node --test ${dir}`, "node", ["--test", ...tests]]);
    if (dir === "tools/perf") steps.push(["perf-check verify", "python3", ["tools/perf/perf.py", "check", "verify"]]);
  }
  return steps;
}

function describe(result, base, files) {
  const lines = [`base ${base.slice(0, 12)}; ${files.length} changed file(s)`];
  if (result.full) {
    lines.push("FULL RUN: cannot decide the affected set because");
    for (const reason of result.reasons.slice(0, 20)) lines.push(`  - ${reason}`);
    if (result.reasons.length > 20) lines.push(`  - ... ${result.reasons.length - 20} more`);
  }
  if (result.docs.length) lines.push(`docs only, no check reads them: ${result.docs.length} file(s)`);
  lines.push(`turbo lint/typecheck/test: ${result.turbo.all ? "all packages" : result.turbo.filters.length ? result.turbo.filters.join(" ") : "skipped, no package changed"}`);
  lines.push(`go build/vet/race test: ${result.go.all ? `all modules${result.go.why ? ` (${result.go.why})` : ""}` : result.go.modules.length ? result.go.modules.join(" ") : "skipped, no module changed"}`);
  lines.push(`perf-check: ${result.perf.length ? result.perf.map((name) => `app-${name}`).join(" ") : "skipped, no app bundle input changed"}`);
  const visual = result.visual;
  lines.push(`ui-visual: ${visual.mode === "none" ? `skipped, ${visual.why}` : visual.mode === "all" ? `all stories (${visual.why})` : `${visual.storyFiles.length} story file(s), ${visual.screenshotIds.length} re-recorded screenshot id(s)`}`);
  if (visual.mode === "stories") for (const file of visual.storyFiles) lines.push(`  ${file}`);
  lines.push("always: graph --check, i18n-check, ui-boundary, ui-stories-check, gate-check");
  return lines.join("\n");
}

function visualSteps(result, results) {
  const visual = result.visual;
  if (visual.mode === "none") return;
  if (!run("storybook-build", "pnpm", ["--filter", "@fm/ui", "build-storybook"], results)) return;
  const playwright = ["packages/ui/visual/container.sh", "node", "node_modules/@playwright/test/cli.js", "test", "-c", "visual/playwright.config.ts"];
  if (visual.mode === "all") run("ui-visual (all stories)", "bash", playwright, results);
  else {
    const index = JSON.parse(fs.readFileSync(path.join(ROOT, "packages/ui/storybook-static/index.json"), "utf8"));
    const ids = [...new Set([...storyIds(index, visual.storyFiles), ...visual.screenshotIds])].sort();
    if (ids.length) run(`ui-visual (${ids.length} stories)`, "bash", [...playwright, "--grep", grepFor(ids)], results);
    else console.log("\n=== ui-visual: no story renders a changed file; storybook build and screenshot budget only");
  }
  run("screenshot-budget", "node", ["tools/ui-stories/screenshot-budget.mjs"], results);
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const base = resolveBase(options.base);
  const head = git("rev-parse", "HEAD").trim();
  const files = changedFiles(base);
  const results = [];
  const started = Date.now();
  const reasons = options.all ? ["--all requested"] : [];
  if (!options.planOnly && !run("graph --check", "node", ["tools/repo-graph/extract.mjs", "--check"], results)) {
    reasons.push("the knowledge graph is stale, so impact queries cannot be trusted; run just graph");
  }
  const result = plan(files, loadContext(ROOT, reasons));
  console.log(`\n${describe(result, base, files)}`);
  if (options.planOnly) return 0;
  run("i18n-check", "node", ["tools/i18n-check/i18n-check.mjs"], results);
  run("ui-boundary", "node", ["tools/ui-boundary/ui-boundary.mjs"], results);
  run("ui-stories-check", "node", ["tools/ui-stories/ui-stories-check.mjs"], results);
  if (base !== head) run(`gate-check-range ${base.slice(0, 12)}..HEAD`, "node", ["tools/autonomy/gate-check.mjs", "--range", `${base}..HEAD`], results);
  if (tryGit("diff", "--cached", "--quiet") === null) run("gate-check (staged)", "node", ["tools/autonomy/gate-check.mjs"], results);
  if (tryGit("diff", "--quiet") === null) console.log("\nnote: unstaged edits are checked but not gate-checked until they are staged or committed");
  for (const [name, command, args] of toolTests(result.tools)) run(name, command, args, results);
  if (result.turbo.all || result.turbo.filters.length) {
    run("turbo lint typecheck test", "pnpm", ["turbo", "run", "lint", "typecheck", "test", ...result.turbo.filters.map((filter) => `--filter=${filter}`)], results);
  }
  if (result.go.all || result.go.modules.length) run("check-go", "bash", ["tools/perf/verify/check-go.sh", ...result.go.modules], results);
  for (const name of result.perf) run(`perf-check app-${name}`, "python3", ["tools/perf/perf.py", "check", `app-${name}`, ...(options.noCache ? ["--no-cache"] : [])], results);
  visualSteps(result, results);
  const failed = results.filter((item) => !item.ok);
  console.log(`\n${result.full ? "full" : "affected"} check: ${results.length - failed.length}/${results.length} passed in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  for (const item of results) console.log(`  ${item.ok ? "pass" : "FAIL"}  ${item.seconds.toFixed(1).padStart(7)} s  ${item.name}`);
  if (!result.full) console.log("this is the lane check; just verify and CI still run everything once per batch");
  return failed.length ? 1 : 0;
}

process.exit(main());
