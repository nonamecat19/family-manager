import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { components, readStory } from "./lib.mjs";
import { optimize } from "./optimize-screenshots.mjs";
import { decode, encode, samePixels } from "./png.mjs";
import { audit, EACH_BYTES, expectedNames } from "./screenshot-budget.mjs";
import { run } from "./ui-stories-check.mjs";

const finding = (key, rule, detail = "") => ({ key, rule, detail });

function io() {
  const lines = { out: [], err: [] };
  return { lines, io: { root: "/nowhere", out: (m) => lines.out.push(m), err: (m) => lines.err.push(m) } };
}

test("a story covers only the component named in its meta, and only when it exports a story", () => {
  const meta = 'const meta = { title: "Components/B", component: B, args: { label: "a", busy: true }, argTypes: { hidden: {} } };\n';
  const covered = readStory("/x/B.stories.tsx", `import { B, Unused } from "./b.tsx";\n${meta}export default meta;\nexport const One = {};`);
  assert.deepEqual([...covered.covered], ["B"]);
  assert.deepEqual([...covered.documented].sort(), ["busy", "label"]);
  assert.equal(covered.documented.has("title"), false);
  const empty = readStory("/x/B.stories.tsx", `${meta}export default meta;`);
  assert.equal(empty.covered.size, 0);
});

test("a subcomponent counts only when a story renders it", () => {
  const file = (render) =>
    readStory("/x/B.stories.tsx", `export default { component: B, subcomponents: { C: C } };\nexport const One = { ${render} };`);
  assert.deepEqual([...file("args: { title: 1 }").covered], ["B"]);
  assert.deepEqual([...file("render: () => <B><C title={1} /></B>").covered], ["B", "C"]);
});

test("only what a render function shows counts", () => {
  const other = readStory("/x/B.stories.tsx", "export default { component: B, args: { tone: 1 } };\nexport const One = { render: () => <Other /> };");
  assert.deepEqual([other.covered.size, other.documented.size], [0, 0]);
  const meta = "const unused = () => <C size={1} />;\nexport default { component: B, subcomponents: { C } };\n";
  const story = readStory("/x/B.stories.tsx", `${meta}export const One = { play: () => use(<C size={1} />) };`);
  assert.deepEqual([[...story.covered], story.attributes.has("C")], [["B"], false]);
  const passed = readStory("/x/B.stories.tsx", "export default { component: B };\nexport const One = { args: { tone: 1 }, render: (args) => <B {...args} /> };");
  assert.deepEqual([[...passed.covered], [...passed.documented]], [["B"], ["tone"]]);
});

test("args inside a play function, exported data and filtered stories document nothing", () => {
  const meta = "export default { component: B };\n";
  const play = readStory("/x/B.stories.tsx", `${meta}export const One = { play: () => { use({ args: { hidden: 1 } }); } };`);
  assert.equal(play.documented.has("hidden"), false);
  assert.equal(readStory("/x/B.stories.tsx", `${meta}export const data = 1;`).covered.size, 0);
  const filtered = readStory("/x/B.stories.tsx", "export default { component: B, excludeStories: /.*/ };\nexport const One = {};");
  assert.equal(filtered.covered.size, 0);
});

test("JSX attributes count only for their own element", () => {
  const story = readStory("/x/B.stories.tsx", "export default { component: B };\nexport const One = { render: () => <B tone=\"a\"><C size={1} /></B> };");
  assert.deepEqual([...story.attributes.get("B")], ["tone"]);
  assert.deepEqual([...story.attributes.get("C")], ["size"]);
});

test("the real library resolves its components", () => {
  const found = components(path.resolve(import.meta.dirname, "../.."));
  const names = found.map((c) => c.name);
  assert.ok(names.includes("Button") && names.includes("Field") && names.includes("NoteRow"));
  assert.deepEqual(found.find((c) => c.name === "Button").props, ["busy", "disabled", "icon", "loading", "onPress", "size", "testID", "title", "tone"]);
  assert.ok(!names.includes("ThemeProvider"));
});

test("any finding fails and lists it; there is no baseline to allow one", () => {
  const { io: options, lines } = io();
  const code = run([], { ...options, findings: [finding("Chip", "no-story", "src/controls.tsx"), finding("Tag", "undocumented-prop:tone", "tone")] });
  assert.equal(code, 1);
  assert.deepEqual(lines.err, ["Chip: no-story src/controls.tsx", "Tag: undocumented-prop:tone tone"]);
  assert.deepEqual(lines.out, ["2 finding(s)"]);
});

test("no finding passes", () => {
  const { io: options, lines } = io();
  assert.equal(run([], { ...options, findings: [] }), 0);
  assert.deepEqual(lines.out, ["0 finding(s)"]);
});

test("the old baseline flags are refused", () => {
  for (const flag of ["--update", "--init"]) {
    const { io: options, lines } = io();
    assert.equal(run([flag], { ...options, findings: [finding("Chip", "no-story")] }), 2);
    assert.deepEqual(lines.err, ["usage: ui-stories-check"]);
  }
});

test("the real library has no finding", () => {
  const { io: options } = io();
  assert.equal(run([], { ...options, root: path.resolve(import.meta.dirname, "../..") }), 0);
});

test("screenshots over 300 KB or a missing directory fail the budget", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ui-shots-"));
  fs.writeFileSync(path.join(dir, "small.png"), Buffer.alloc(10));
  assert.deepEqual(audit(dir).problems, []);
  fs.writeFileSync(path.join(dir, "big.png"), Buffer.alloc(EACH_BYTES + 1));
  assert.equal(audit(dir).problems.length, 1);
  assert.equal(audit(path.join(dir, "missing")).problems.length, 1);
});

test("the screenshot set must equal the story set", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ui-set-"));
  const index = path.join(dir, "index.json");
  fs.writeFileSync(index, JSON.stringify({ entries: { a: { id: "a--one", type: "story" }, b: { id: "a--docs", type: "docs" } } }));
  const shots = path.join(dir, "shots");
  fs.mkdirSync(shots);
  for (const scheme of ["light", "dark"]) for (const size of ["phone", "desktop"]) fs.writeFileSync(path.join(shots, `a--one-${scheme}-${size}.png`), "x");
  assert.deepEqual(audit(shots, index).problems, []);
  fs.rmSync(path.join(shots, "a--one-dark-phone.png"));
  fs.writeFileSync(path.join(shots, "old--story-light-phone.png"), "x");
  assert.deepEqual(audit(shots, index).problems, ["missing screenshot a--one-dark-phone.png", "orphan screenshot old--story-light-phone.png"]);
});

test("visual-only tags narrow the expected screenshots", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ui-only-"));
  const index = path.join(dir, "index.json");
  const entries = {
    a: { id: "a--light", type: "story", tags: ["visual-only-light"] },
    b: { id: "b--phone", type: "story", tags: ["visual-only-phone"] },
    c: { id: "c--both", type: "story", tags: ["visual-only-dark", "visual-only-desktop"] },
  };
  fs.writeFileSync(index, JSON.stringify({ entries }));
  assert.deepEqual(expectedNames(index), [
    "a--light-light-desktop.png",
    "a--light-light-phone.png",
    "b--phone-dark-phone.png",
    "b--phone-light-phone.png",
    "c--both-dark-desktop.png",
  ]);
});

test("re-encoded screenshots keep every pixel and never grow", () => {
  const width = 37;
  const height = 11;
  const many = { width, height, data: Buffer.alloc(width * height * 4) };
  for (let i = 0; i < many.data.length; i += 4) many.data.set([(i * 7) & 0xff, (i * 13) & 0xff, (i * 29) & 0xff, 255], i);
  const few = { width, height, data: Buffer.alloc(width * height * 4) };
  for (let i = 0; i < few.data.length; i += 4) few.data.set(i % 12 === 0 ? [10, 20, 30, 255] : [250, 250, 250, 255], i);
  const clear = { width, height, data: few.data.map((v, i) => (i % 8 === 3 ? 128 : v)) };
  for (const image of [many, few, clear]) assert.ok(samePixels(decode(encode(image)), image));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ui-png-"));
  const file = path.join(dir, "shot.png");
  fs.writeFileSync(file, encode(many));
  const first = fs.readFileSync(file);
  assert.equal(optimize(file).after, first.length);
  assert.ok(fs.readFileSync(file).equals(first));
});
