#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const SECRET_KIND = /^\s*(?:-\s+)?["']?kind["']?\s*:\s*(?:!\S+\s+|&\S+\s+)?["']?Secret["']?\s*,?\s*(?:#.*)?$/m;
const INLINE_SECRET_KIND = /[{,][ \t]*["']?kind["']?[ \t]*:[ \t]*["']?Secret["']?[ \t]*(?=[,}#\r]|$)/m;
const MANIFEST = /\.(?:ya?ml|json|tpl|tmpl)(?![A-Za-z0-9])|(?:^|\/)Kustomization$/i;
const AGE_IDENTITY = /AGE-SECRET-KEY-1[0-9A-Z]{50,}/;
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----\s*(?:\\n)?\s*(?:[A-Za-z][A-Za-z-]*: [^\n]*\n\s*)*[A-Za-z0-9+/]{40,}/;
const PLACEHOLDER = /^(?:""|''|["']?CHANGE_ME[A-Za-z0-9_]*["']?)$/;
const COMMENTED_VALUE = /^\s*#\s*["']?[A-Za-z0-9_.-]+["']?\s*:\s*(?!["']?CHANGE_ME)\S+\s*$/m;
const SELF_TEST = "infra/k8s/secrets/check.test.mjs";
const CIPHERTEXT = /^["']?ENC\[AES256_GCM,[^\]]*\]["']?$/;

function secretValues(document) {
  const values = [];
  let blockIndent = null;
  for (const line of document.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const indent = line.length - line.trimStart().length;
    if (blockIndent !== null && indent > blockIndent) {
      const entry = line.match(/^\s*[^\s:]+\s*:\s*(\S.*?)\s*$/);
      values.push(entry ? entry[1] : line.trim());
      continue;
    }
    blockIndent = null;
    const block = line.match(/^\s*(?:-\s+)?["']?(?:data|stringData)["']?\s*:\s*(.*?)\s*$/);
    if (!block) continue;
    if (block[1] === "") blockIndent = indent;
    else if (block[1] !== "{}") values.push(block[1]);
  }
  return values;
}

export function findings(file, content) {
  const problems = [];
  if (AGE_IDENTITY.test(content)) problems.push("holds an age private identity");
  if (!/_test\.go$/.test(file) && PRIVATE_KEY.test(content)) problems.push("holds a private key");
  if (!MANIFEST.test(file)) {
    for (const block of content.split(/^(?:---|```.*|~~~.*)\s*$/m)) {
      if (SECRET_KIND.test(block) && !secretValues(block).every((value) => PLACEHOLDER.test(value))) {
        problems.push("holds a Secret with a plaintext value");
      }
    }
    if (file !== SELF_TEST && INLINE_SECRET_KIND.test(content) && /["']?(?:data|stringData)["']?\s*:\s*\{/.test(content)) {
      problems.push("holds a Secret in a one-line form that cannot be checked");
    }
    return [...new Set(problems)];
  }
  if (/^\s*secretGenerator\s*:/m.test(content)) problems.push("generates a Secret from values in the repository");
  if (INLINE_SECRET_KIND.test(content)) problems.push("declares a Secret in a one-line form that cannot be checked");

  for (const document of content.split(/^---\s*$/m)) {
    if (!SECRET_KIND.test(document)) continue;
    const values = secretValues(document);
    if (/\.enc\.ya?ml$/.test(file)) {
      if (!/^sops:\s*$/m.test(content) || !/^\s+mac:\s*ENC\[/m.test(content)) {
        problems.push("is named as encrypted but carries no SOPS metadata");
      } else if (!values.every((value) => CIPHERTEXT.test(value) || value === '""' || value === "''")) {
        problems.push("has a Secret value that is not encrypted");
      }
    } else if (/\.template\.ya?ml$/.test(file)) {
      if (COMMENTED_VALUE.test(document)) problems.push("is a template with a value in a comment");
      if (!values.every((value) => PLACEHOLDER.test(value))) {
        problems.push("is a template but has a value that is not empty or CHANGE_ME");
      }
    } else {
      problems.push("declares a Secret outside a .enc.yaml or .template.yaml file");
    }
  }
  return [...new Set(problems)];
}

function main() {
  const root = path.resolve(import.meta.dirname, "../../..");
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 32 << 20,
  })
    .split("\0")
    .filter(Boolean);

  let failed = 0;
  let scanned = 0;
  for (const file of files) {
    const full = path.join(root, file);
    let stat;
    try {
      stat = fs.lstatSync(full);
    } catch {
      continue;
    }
    if (!stat.isFile() || stat.size > 4 << 20) continue;
    scanned += 1;
    for (const problem of findings(file, fs.readFileSync(full, "utf8"))) {
      console.error(`k8s-secrets-check: ${file} ${problem}`);
      failed += 1;
    }
  }
  if (failed) process.exit(1);
  console.log(`k8s-secrets-check: ok, ${scanned} files`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
