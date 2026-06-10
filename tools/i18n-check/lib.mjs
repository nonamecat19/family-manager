import fs from "node:fs";
import path from "node:path";

import * as go from "./go.mjs";
import { KEY_CONSUMERS, LOCALES, PLURAL_FORMS, SHARED_CATALOGS, TARGETS, UNTRANSLATED } from "./targets.mjs";
import * as ts from "./ts.mjs";

const SKIP_DIRS = new Set([
  "node_modules", ".expo", ".turbo", "dist", "build", "android", "ios", "desktop", "scripts", "testdata", "db",
]);
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$|_test\.go$|\.d\.ts$/;

function walk(dir, pattern) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) out.push(...walk(full, pattern));
    } else if (entry.isFile() && pattern.test(entry.name) && !TEST_FILE.test(entry.name)) {
      out.push(full);
    }
  }
  return out.sort();
}

export function isText(value) {
  let rest = value.replace(/\bX{2,}\b|\{\w+\}|%[-+# 0-9.*]*[a-zA-Z]|https?:\/\/\S+|\S+@\S+\.\S+/g, " ");
  for (const word of UNTRANSLATED) rest = rest.replaceAll(word, " ");
  return /\p{L}{2,}/u.test(rest);
}

const hasCyrillic = (value) => /\p{Script=Cyrillic}/u.test(value);
const values = (forms) => (typeof forms === "string" ? [forms] : Object.values(forms));
const unique = (list) => [...new Set(list)].sort();

function loadCatalogs(root, dirs, kind) {
  const groups = new Map();
  const extension = kind === "go" ? "go" : "ts";
  const names = new RegExp(`^(${LOCALES.join("|")})\\.${extension}$`);
  for (const dir of dirs) {
    for (const file of walk(path.join(root, dir), names)) {
      const locale = path.basename(file, `.${extension}`);
      const text = fs.readFileSync(file, "utf8");
      const entries = kind === "go" ? go.catalogEntries(text, locale, file) : ts.catalogEntries(file, text, locale);
      if (!entries) continue;
      const key = path.dirname(file);
      if (!groups.has(key)) groups.set(key, {});
      groups.get(key)[locale] = { file, entries };
    }
  }
  return [...groups].map(([dir, locales]) => ({ dir, locales }));
}

function references(root, target) {
  const into = { exact: new Set(), prefixes: new Set(), patterns: [] };
  const own = target.roots.filter((dir) => dir.startsWith("apps/"));
  const dirs = own.length > 0 ? [...own, ...KEY_CONSUMERS.filter((dir) => dir !== "apps")] : KEY_CONSUMERS;
  for (const dir of dirs) {
    for (const file of walk(path.join(root, dir), /\.tsx?$/)) {
      if (/^(en|uk)\.ts$/.test(path.basename(file))) continue;
      ts.keyReferences(file, fs.readFileSync(file, "utf8"), into);
    }
  }
  return into;
}

function isUsed(key, refs) {
  if (refs.exact.has(key)) return true;
  const parts = key.split(".");
  for (let i = parts.length - 1; i >= 2; i -= 1) {
    if (refs.prefixes.has(`${parts.slice(0, i).join(".")}.`)) return true;
  }
  return refs.patterns.some((pattern) => pattern.test(key));
}

function goUsage(root, target, group) {
  const used = new Set();
  const declared = new Map();
  for (const dir of target.roots) {
    for (const file of walk(path.join(root, dir), /\.go$/)) {
      const base = path.basename(file);
      if (base === "en.go" || base === "uk.go") continue;
      const text = fs.readFileSync(file, "utf8");
      const constants = go.keyConstants(text);
      if (path.dirname(file) === group.dir) {
        for (const [name, constant] of constants) declared.set(name, { ...constant, file });
      }
      const tokens = go.tokenize(text);
      for (let i = 0; i < tokens.length; i += 1) {
        if (constants.has(tokens[i].value) && tokens[i + 1]?.value === "Key" && tokens[i + 2]?.value === "=") i += 3;
        else used.add(tokens[i].value);
      }
    }
  }
  return { used, declared };
}

function parity(group, kind, report) {
  const [base, other] = LOCALES.map((locale) => group.locales[locale]);
  for (const locale of LOCALES) {
    if (!group.locales[locale]) report("missing-locale", group.dir, 1, locale);
  }
  if (!base || !other) return;

  for (const [from, to] of [[base, other], [other, base]]) {
    for (const [key, entry] of from.entries) {
      if (!to.entries.has(key)) report("missing-key", to.file, entry.line, key);
    }
  }

  const slots = (forms) =>
    kind === "go" ? go.verbs(forms) : unique(values(forms).flatMap(ts.placeholders));

  for (const [key, entry] of base.entries) {
    const translated = other.entries.get(key);
    if (!translated) continue;
    if (JSON.stringify(slots(entry.forms)) !== JSON.stringify(slots(translated.forms))) {
      report("placeholders", other.file, translated.line, key);
    }
    if (typeof entry.forms !== typeof translated.forms) report("plural", other.file, translated.line, key);
  }

  for (const locale of LOCALES) {
    const { file, entries } = group.locales[locale];
    for (const [key, entry] of entries) {
      if (typeof entry.forms === "object" && PLURAL_FORMS[locale].some((form) => !(form in entry.forms))) {
        report("plural", file, entry.line, key);
      }
      for (const value of values(entry.forms)) {
        if (locale === "uk" && !hasCyrillic(value) && isText(value) && /\p{Script=Latin}{2,}/u.test(value)) {
          report("english-in-uk", file, entry.line, key);
          break;
        }
        if (locale === "en" && hasCyrillic(value.replaceAll("Українська", ""))) {
          report("cyrillic-in-en", file, entry.line, key);
          break;
        }
      }
    }
  }
}

function manifestFindings(root, target, report) {
  for (const relative of target.manifests ?? []) {
    const file = path.join(root, relative);
    if (!fs.existsSync(file)) continue;
    for (const widget of JSON.parse(fs.readFileSync(file, "utf8")).widgets) {
      for (const field of ["label", "description"]) {
        const value = widget[field];
        if (value === undefined) continue;
        if (typeof value === "string") report("widget-text", file, 1, `${widget.id}.${field}`);
        else if (!value.en || !value.uk) report("missing-locale", file, 1, `${widget.id}.${field}`);
        else if (!hasCyrillic(value.uk) && isText(value.uk)) report("english-in-uk", file, 1, `${widget.id}.${field}`);
        else if (hasCyrillic(value.en)) report("cyrillic-in-en", file, 1, `${widget.id}.${field}`);
      }
    }
  }
}

export function check(root, name) {
  const target = TARGETS[name];
  const findings = [];
  const report = (rule, file, line, detail) => {
    findings.push({ rule, file: path.relative(root, file).split(path.sep).join("/"), line, detail });
  };

  if (!target.roots.some((dir) => fs.existsSync(path.join(root, dir)))) {
    throw new Error(`${name}: none of ${target.roots.join(", ")} exists`);
  }

  const groups = loadCatalogs(root, target.catalogs, target.kind);
  if (target.needsCatalog && groups.length === 0) {
    report("missing-catalog", path.join(root, target.roots[0]), 1, name);
  }
  for (const group of groups) parity(group, target.kind, report);

  if (target.kind === "go") {
    for (const group of groups) {
      const { used, declared } = goUsage(root, target, group);
      for (const [constant, { value, file, line }] of declared) {
        for (const locale of LOCALES) {
          const catalog = group.locales[locale];
          if (catalog && !catalog.entries.has(constant)) report("missing-key", catalog.file, line, constant);
        }
        if (!used.has(constant) && !used.has(`"${value}"`)) report("unused-key", file, line, constant);
      }
    }
  } else {
    const refs = groups.length > 0 ? references(root, target) : null;
    for (const group of groups) {
      const base = group.locales[LOCALES[0]];
      if (!base) continue;
      for (const [key, entry] of base.entries) {
        if (!isUsed(key, refs)) report("unused-key", base.file, entry.line, key);
      }
    }

    const shared = loadCatalogs(root, SHARED_CATALOGS, "ts");
    const known = new Set([...groups, ...shared].flatMap((g) => [...(g.locales[LOCALES[0]]?.entries.keys() ?? [])]));
    for (const dir of target.roots) {
      for (const file of walk(path.join(root, dir), /\.tsx?$/)) {
        if (/^(en|uk)\.ts$/.test(path.basename(file))) continue;
        const { typed, locale, calls } = ts.sourceFindings(file, fs.readFileSync(file, "utf8"), isText);
        for (const f of typed) report("typed-text", file, f.line, f.detail);
        for (const f of locale) report("no-locale", file, f.line, f.detail);
        if (groups.length === 0) continue;
        for (const call of calls) {
          if (call.detail.includes(".") && !known.has(call.detail)) report("missing-key", file, call.line, call.detail);
        }
      }
    }
  }

  manifestFindings(root, target, report);
  return findings;
}

export const identity = (f) => `${f.rule} ${f.file} ${f.detail}`;

export function compare(baseline, current) {
  const left = new Map();
  for (const id of baseline) left.set(id, (left.get(id) ?? 0) + 1);
  const grown = [];
  for (const id of current) {
    if (left.get(id) > 0) left.set(id, left.get(id) - 1);
    else grown.push(id);
  }
  const shrunk = [...left].flatMap(([id, n]) => Array(n).fill(id));
  return { grown, shrunk };
}
