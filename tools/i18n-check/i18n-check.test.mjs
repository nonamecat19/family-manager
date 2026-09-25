import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { catalogEntries, verbs } from "./go.mjs";
import { run } from "./i18n-check.mjs";
import { check, compare } from "./lib.mjs";

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "i18n-check-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  const catalog = (locale, body) =>
    write(`apps/finance/components/i18n/translations/${locale}.ts`, `export const ${locale} = {${body}} as const;`);
  const rules = (target = "finance") => check(root, target).map((f) => `${f.rule}:${f.detail}`).sort();
  return { root, write, catalog, rules };
}

test("keys, placeholders and plural forms are compared", (t) => {
  const f = fixture(t);
  f.write("apps/finance/app/a.ts", 't("a.hello"); t("a.days"); t("a.only"); t("a.kind"); t("a.gone");');
  f.catalog(
    "en",
    '"a.hello": "Hi {name}", "a.days": { one: "{count} day", other: "{count} days" }, "a.only": "Only", "a.kind": { one: "x1", other: "xs" }',
  );
  f.catalog(
    "uk",
    '"a.hello": "Привіт {nam}", "a.days": { one: "{count} день", other: "{count} днів" }, "a.kind": "вид", "a.extra": "Зайве"',
  );
  assert.deepEqual(f.rules(), [
    "missing-key:a.extra",
    "missing-key:a.gone",
    "missing-key:a.only",
    "placeholders:a.hello",
    "plural:a.days",
    "plural:a.kind",
  ]);
});

test("unused keys honour prefixes and templates", (t) => {
  const f = fixture(t);
  f.write("apps/finance/app/a.ts", 'key("a.month", n); t(`a.day.${n}`); t("a.used");');
  f.write("apps/tasks/app/a.ts", 't("a.dead");');
  f.write("apps/finance/app/b.ts", "const s = `${x}.${y}`;");
  const body = (v) => `"a.month.1": "${v}", "a.day.2": "${v}", "a.used": "${v}", "a.dead": "${v}"`;
  f.catalog("en", body("Word"));
  f.catalog("uk", body("Слово"));
  assert.deepEqual(f.rules(), ["unused-key:a.dead"]);
});

test("a wrong language in either catalog is found", (t) => {
  const f = fixture(t);
  f.write("apps/finance/app/a.ts", 't("a.one"); t("a.two"); t("a.three");');
  f.catalog("en", '"a.one": "January", "a.two": "Привіт", "a.three": "Telegram {name}"');
  f.catalog("uk", '"a.one": "January", "a.two": "Привіт", "a.three": "Telegram {name}"');
  assert.deepEqual(f.rules(), ["cyrillic-in-en:a.two", "english-in-uk:a.one"]);
});

test("typed text and locale-less formatting are found", (t) => {
  const f = fixture(t);
  f.catalog("en", "");
  f.catalog("uk", "");
  f.write(
    "apps/finance/app/a.tsx",
    `export default function S() {
       Alert.alert("Failed hard");
       d.toLocaleDateString(); d.toLocaleString(undefined, o); d.toLocaleDateString(locale);
       return <V accessibilityLabel="Close it" placeholder={on ? "Name" : t("x")} testID="not-text" edges={["top"]} options={{ title: "Home page" }} hint="XXXX-XXXX">
         Hello there {flag && "Yes please"} {value} · UAH
       </V>;
     }`,
  );
  assert.deepEqual(f.rules(), [
    "no-locale:toLocaleDateString",
    "no-locale:toLocaleString",
    "typed-text:Close it",
    "typed-text:Failed hard",
    "typed-text:Hello there",
    "typed-text:Home page",
    "typed-text:Name",
    "typed-text:Yes please",
  ]);
});

test("a target without a catalog does not pass vacuously", (t) => {
  const f = fixture(t);
  f.write("apps/home/app/a.ts", "export const a = 1;");
  f.write("apps/tui/internal/a.go", "package a");
  assert.deepEqual(f.rules("home"), ["missing-catalog:home"]);
  assert.deepEqual(f.rules("tui"), ["missing-catalog:tui"]);
  assert.throws(() => check(f.root, "notes"), /none of/);
});

test("an unreadable catalog is an error", (t) => {
  const f = fixture(t);
  f.catalog("en", "...shared");
  assert.throws(() => f.rules(), /cannot be read/);
});

test("Go catalogs are checked for parity, verbs and use", (t) => {
  const f = fixture(t);
  const dir = "services/telegram/internal/i18n";
  f.write(`${dir}/keys.go`, 'package i18n\nconst (\n\tA Key = "a"\n\tB Key = "b"\n\tC Key = "c"\n)\n');
  f.write(`${dir}/en.go`, 'package i18n\nvar en = map[Key]string{\n\tA: "Hi %s " + "and %d",\n\tB: "Bye",\n}\n');
  f.write(`${dir}/uk.go`, 'package i18n\nvar uk = map[Key]string{\n\tA: "Привіт %s",\n\tB: "Bye", // {\n}\n');
  f.write("services/telegram/internal/bot/bot.go", "package bot\nvar x = []any{i18n.A, i18n.B}\n");
  assert.deepEqual(f.rules("telegram"), [
    "english-in-uk:B",
    "missing-key:C",
    "missing-key:C",
    "placeholders:A",
    "unused-key:C",
  ]);
  assert.deepEqual(verbs("100%% of %s, %-5.2f"), ["%s", "%-5.2f"]);
  assert.throws(() => catalogEntries("var en = map[Key]string{ A: other }", "en", "x.go"), /not a string literal/);
});

test("widget manifests need both languages", (t) => {
  const f = fixture(t);
  f.write("packages/widgets/src/a.ts", "export const a = 1;");
  f.write(
    "apps/finance/components/widgets/widgets.json",
    JSON.stringify({
      widgets: [{ id: "W", label: "Month", description: { en: "Spending", uk: "Витрати" } }],
    }),
  );
  assert.deepEqual(f.rules("widgets"), ["widget-text:W.label"]);
});

test("compare counts repeated findings", () => {
  assert.deepEqual(compare(["a", "a", "b"], ["a", "c"]), { grown: ["c"], shrunk: ["a", "b"] });
});

test("the baseline only shrinks and a target requires zero", (t) => {
  const f = fixture(t);
  for (const dir of ["finance", "home", "notes", "recipes", "storybook", "tasks", "tui"]) f.write(`apps/${dir}/README.md`, "x");
  for (const dir of ["packages/ui/src", "packages/i18n/src", "packages/widgets/src", "libs/go"]) f.write(`${dir}/x.md`, "x");
  f.write("services/telegram/x.md", "x");
  f.write("services/notifications/x.md", "x");
  f.catalog("en", "");
  f.catalog("uk", "");
  const screen = (...words) => f.write("apps/finance/app/a.tsx", `const a = <V>${words.map((w) => `<T>${w}</T>`).join("")}</V>;`);
  const baseline = path.join(f.root, "baseline.json");
  const go = (...args) => run(args, { root: f.root, baseline, out: () => {}, err: () => {} });
  const recorded = () => JSON.parse(fs.readFileSync(baseline, "utf8")).finance;

  screen("One", "Two");
  assert.equal(go(), 1);
  assert.equal(go("--init"), 0);
  assert.equal(go(), 0);
  assert.equal(go("--init"), 1);
  assert.equal(go("finance"), 1);

  screen("One", "Two", "Three");
  assert.equal(go(), 1);
  assert.equal(go("--update"), 1);
  assert.equal(recorded().length, 2);

  screen("One");
  assert.equal(go(), 1);
  assert.equal(go("--update"), 0);
  assert.equal(recorded().length, 1);
  assert.equal(go(), 0);

  screen();
  assert.equal(go("finance"), 0);
  assert.equal(go("--update"), 0);
  assert.equal(go("nope"), 2);
  assert.equal(go("finance", "extra"), 2);
});
