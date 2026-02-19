import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { APPS, checkApp, checkLibrary, compare } from "./lib.mjs";
import { run } from "./ui-boundary.mjs";

const rules = (code, relative = "components/x.tsx") =>
  checkApp(`/repo/apps/finance/${relative}`, code, relative).map((v) => `${v.rule}:${v.detail}`);

test("visual react-native imports fail and the allowlist passes", () => {
  assert.deepEqual(rules('import { View, Linking, Platform } from "react-native";'), ["visual-import:react-native:View"]);
  assert.deepEqual(rules('import type { ViewProps } from "react-native";'), []);
  assert.deepEqual(rules('import { type TextInput, AppState } from "react-native";'), []);
  assert.deepEqual(rules('import * as RN from "react-native";'), ["visual-import:react-native"]);
  assert.deepEqual(rules('const RN = require("react-native");'), ["visual-import:react-native"]);
  assert.deepEqual(rules('export { Text as Label } from "react-native";'), ["visual-import:react-native:Text"]);
});

test("svg and date picker imports fail", () => {
  assert.deepEqual(rules('import Svg from "react-native-svg";'), ["visual-import:react-native-svg"]);
  assert.deepEqual(rules('import P from "@react-native-community/datetimepicker";'), [
    "visual-import:@react-native-community/datetimepicker",
  ]);
});

test("className, style and colour literals fail", () => {
  const code = 'const a = <X className="p-2" contentContainerStyle={s} style={s} />;';
  assert.deepEqual(rules(code), ["class-name:className", "style:contentContainerStyle", "style:style"]);
  assert.deepEqual(rules('const c = ["#fff", "#A1B2C3", "rgba(0,0,0,0.5)", "bg-[#123456]"];'), [
    "colour-literal:#fff",
    "colour-literal:#A1B2C3",
    "colour-literal:rgba(0,0,0,0.5)",
    "colour-literal:bg-[#123456]",
  ]);
  assert.deepEqual(rules('const c = ["issue #1234 is open", "#", "tag#abc"];'), []);
});

test("device data on the allowlist may hold colour literals, and nothing else is exempt", () => {
  const code = 'export const PRESETS = ["#FFFFFF", "#FF0000"];';
  assert.deepEqual(checkApp("/repo/apps/home/lib/colors.ts", code, "lib/colors.ts", "home"), []);
  assert.deepEqual(
    checkApp("/repo/apps/home/lib/other.ts", code, "lib/other.ts", "home").map((v) => v.rule),
    ["colour-literal", "colour-literal"],
  );
  assert.deepEqual(
    checkApp("/repo/apps/finance/lib/colors.ts", code, "lib/colors.ts", "finance").map((v) => v.rule),
    ["colour-literal", "colour-literal"],
  );
  const view = 'import { View } from "react-native"; export const P = ["#FFFFFF"];';
  assert.deepEqual(checkApp("/repo/apps/home/lib/colors.ts", view, "lib/colors.ts", "home").map((v) => v.rule), ["visual-import"]);
});

test("only a route default export may return JSX", () => {
  const code = "export default function Screen() { return <Page />; }\nfunction Row() { return <Item />; }";
  assert.deepEqual(rules(code, "app/index.tsx"), ["component:Row"]);
  assert.deepEqual(rules(code, "components/index.tsx"), ["component:Screen", "component:Row"]);
  assert.deepEqual(rules("function Screen() { return <Page />; }\nexport default memo(Screen);", "app/a.tsx"), []);
  assert.deepEqual(rules("export default () => <Page />;", "app/a.tsx"), []);
});

test("components are found in every shape, inline callbacks are not", () => {
  assert.deepEqual(rules("const A = memo(() => <X />);"), ["component:A"]);
  assert.deepEqual(rules("const renderRow = (i) => (i ? <X /> : null);"), ["component:renderRow"]);
  assert.deepEqual(rules("function L({ d }) { return d.map((i) => <X key={i} />); }"), ["component:L"]);
  assert.deepEqual(rules("class B { render() { return <X />; } }"), ["component:B"]);
  assert.deepEqual(rules("export default function () { return <X />; }"), ["component:default"]);
  assert.deepEqual(rules("export default function S() { return <L renderItem={(i) => <X i={i} />} />; }", "app/a.tsx"), []);
  assert.deepEqual(rules("function useX() { const f = () => 1; return f(); }"), []);
});

test("a renderless provider passes only in providers/", () => {
  const renderless = "export function Gate({ children }) { return ok ? <Ctx.Provider value={1}>{children}</Ctx.Provider> : <Redirect href='/' />; }";
  assert.deepEqual(rules(renderless, "providers/gate.tsx"), []);
  assert.deepEqual(rules(renderless, "components/gate.tsx"), ["component:Gate"]);
  const library = 'import { Loading } from "@fm/ui";\nexport function Gate({ children }) { return ready ? <>{children}</> : <Loading />; }';
  assert.deepEqual(rules(library, "providers/gate.tsx"), []);
  assert.deepEqual(rules("export function Gate() { return <Spinner />; }", "providers/gate.tsx"), ["component:Gate"]);
});

test("the library may not import data, SDK or router modules", () => {
  const found = checkLibrary(
    "/repo/packages/ui/src/a.tsx",
    'import { useX } from "@fm/api";\nimport type { N } from "@fm/sdk/notes/v1/notes_pb";\nimport { router } from "expo-router";\nimport { organicTheme } from "@fm/theme";\ntype T = import("@fm/api").Thing;',
  );
  assert.deepEqual(found.map((v) => v.detail), ["@fm/api", "@fm/sdk/notes/v1/notes_pb", "expo-router", "@fm/api"]);
});

test("a file that does not parse is an error, not a pass", () => {
  assert.throws(() => rules("const = <"), /cannot parse/);
});

test("compare separates growth from shrinkage", () => {
  const { grown, shrunk } = compare({ a: { style: 2 } }, { a: { style: 1 }, b: { component: 1 } });
  assert.deepEqual(grown, [{ file: "b", rule: "component", was: 0, is: 1 }]);
  assert.deepEqual(shrunk, [{ file: "a", rule: "style", was: 2, is: 1 }]);
});

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ui-boundary-"));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  for (const app of APPS) write(`apps/${app}/app/index.tsx`, "export default function S() { return <Page />; }");
  write("packages/ui/src/index.ts", "export const a = 1;");
  const baselines = path.join(root, "baseline");
  const log = [];
  const go = (...args) => run(args, { root, baselines, out: (m) => log.push(m), err: (m) => log.push(m) });
  return { root, write, baselines, go, log };
}

test("the baseline only goes down", (t) => {
  const f = fixture();
  t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  const file = path.join(f.baselines, "finance.json");
  f.write("apps/finance/components/a.tsx", 'const c = ["#fff", "#000"];');

  assert.equal(f.go(), 1);
  assert.equal(f.go("--init"), 0);
  assert.equal(f.go(), 0);

  f.write("apps/finance/components/a.tsx", 'const c = ["#fff", "#000", "#111"];');
  assert.equal(f.go(), 1);
  assert.equal(f.go("--update"), 1);
  assert.equal(f.go("--init"), 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { "components/a.tsx": { "colour-literal": 2 } });

  f.write("apps/finance/components/a.tsx", 'const c = ["#fff"];');
  assert.equal(f.go("finance"), 1);
  assert.equal(f.go("--update", "finance"), 0);
  assert.equal(f.go("finance"), 0);

  f.write("apps/finance/components/a.tsx", "const c = [];");
  assert.equal(f.go("--update"), 0);
  assert.equal(fs.existsSync(file), false);
});

test("a path argument requires zero violations", (t) => {
  const f = fixture();
  t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  f.write("apps/finance/components/a.tsx", 'const c = "#fff";');
  f.go("--init");

  assert.equal(f.go("finance", "components"), 1);
  assert.equal(f.go("finance", "apps/finance/components/a.tsx"), 1);
  assert.equal(f.go("finance", "app"), 0);
  assert.equal(f.go("nope"), 2);
  assert.throws(() => f.go("finance", "../notes"), /not a path inside/);
  fs.mkdirSync(path.join(f.root, "apps/finance/empty"));
  assert.equal(f.go("finance", "empty"), 2);
});

test("the library takes colour from the theme, not from classes", () => {
  const found = (code) => checkLibrary("/repo/packages/ui/src/x.tsx", code).map((v) => v.detail);
  assert.deepEqual(found('const a = <X className="flex-1 bg-accent px-3 text-white border-b border-divider" />;'), [
    "bg-accent",
    "text-white",
    "border-divider",
  ]);
  assert.deepEqual(found("const a = `${size} dark:hover:bg-neutral-100/70 ${on ? 'text-accent2-800' : ''}`;"), [
    "dark:hover:bg-neutral-100/70",
    "text-accent2-800",
  ]);
  assert.deepEqual(found('const a = "bg-[#123456] text-[rgb(1,2,3)] bg-red-500 border-t-transparent bg-fg-dark !text-primary-fg [color:red]";'), [
    "bg-[#123456]",
    "text-[rgb(1,2,3)]",
    "bg-red-500",
    "border-t-transparent",
    "bg-fg-dark",
    "!text-primary-fg",
    "[color:red]",
  ]);
  assert.deepEqual(found("const a = `p-2 bg-${tone}`; const b = `text-neutral-${step}`; const c = 'border-' + tone;"), [
    "bg-",
    "text-neutral-",
    "border-",
  ]);
  const arbitrary = "bg-[white] text-[red] bg-[color-mix(in_srgb,red,blue)] shadow-[0_1px_2px_#000] shadow-[0_1px_2px_red] [border:1px_solid_red]";
  assert.deepEqual(found(`const a = "${arbitrary}";`), arbitrary.split(" "));
  assert.deepEqual(found("const a = `bg-accent/${o}`; const b = `bg-[${hex}]`;"), ["bg-accent/", "bg-["]);
  assert.deepEqual(
    found('const a = "text-14 text-center border-2 border-b border-dashed border-[1.5px] shadow-lg rounded-2xl leading-[21px] text-[13px] opacity-50 [border-radius:4px] [outline:none] bg-[center_top_1rem]";'),
    [],
  );
  assert.deepEqual(found('const a = `${x} text-14`; const b = t("ui.increase");'), []);
});
