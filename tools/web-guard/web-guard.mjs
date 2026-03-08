#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const FORBIDDEN = /tiptap|prosemirror|dompurify|react-native-enriched/gi;
const USAGE = "usage: web-guard <app> [--dir <existing export dir>]";

export function scan(directory) {
  const hits = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(m?js|html)$/.test(entry.name)) {
        const text = fs.readFileSync(full, "utf8");
        const found = [...new Set([...text.matchAll(FORBIDDEN)].map((match) => match[0].toLowerCase()))];
        if (found.length > 0) hits.push({ file: path.relative(directory, full), found });
      }
    }
  };
  walk(directory);
  return hits;
}

function exportWeb(app, output) {
  const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("EXPO_PUBLIC_")));
  Object.assign(environment, {
    CI: "1",
    EXPO_OFFLINE: "1",
    EXPO_NO_DOTENV: "1",
    EXPO_NO_TELEMETRY: "1",
    EXPO_PUBLIC_API_ENV: "production",
    NODE_ENV: "production",
  });
  const result = spawnSync("pnpm", ["exec", "expo", "export", "--platform", "web", "--output-dir", output, "--clear"], {
    cwd: path.join(ROOT, "apps", app),
    env: environment,
    encoding: "utf8",
  });
  if (result.status !== 0) throw new Error(`expo export failed for ${app}:\n${(result.stdout + result.stderr).slice(-4000)}`);
}

function main(argv) {
  const [app, flag, given] = argv;
  if (!app || (flag !== undefined && (flag !== "--dir" || !given))) {
    console.error(USAGE);
    return 2;
  }
  if (!fs.existsSync(path.join(ROOT, "apps", app, "app.config.js"))) {
    console.error(`unknown app: ${app}`);
    return 2;
  }
  const output = given ? path.resolve(given) : fs.mkdtempSync(path.join(os.tmpdir(), `fm-web-guard-${app}-`));
  try {
    if (!given) exportWeb(app, output);
    const files = scan(output);
    const scripts = fs.existsSync(path.join(output, "_expo/static/js/web"));
    if (!scripts) {
      console.error(`no web scripts under ${output}`);
      return 1;
    }
    if (files.length > 0) {
      for (const hit of files) console.error(`${hit.file}: ${hit.found.join(", ")}`);
      console.error(`${app}: the web export contains a rich text library the web build must not ship (ADR 0025)`);
      return 1;
    }
    console.log(`${app}: web export has no tiptap, prosemirror, dompurify or react-native-enriched-html`);
    return 0;
  } finally {
    if (!given) fs.rmSync(output, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
