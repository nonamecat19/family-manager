import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { compare, count, readStory } from "./lib.mjs";
import { audit, EACH_BYTES } from "./screenshot-budget.mjs";
import { run } from "./ui-stories-check.mjs";

const finding = (key, rule, detail = "") => ({ key, rule, detail });

function setup(initial) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ui-stories-"));
  const baseline = path.join(dir, "baseline.json");
  if (initial) fs.writeFileSync(baseline, JSON.stringify(initial));
  const lines = { out: [], err: [] };
  const io = { root: dir, baseline, out: (m) => lines.out.push(m), err: (m) => lines.err.push(m) };
  return { dir, baseline, lines, io };
}

test("a story file reports the components it imports and the props it mentions", () => {
  const story = readStory(
    "/x/Button.stories.tsx",
    'import { Button as B, type Props } from "./primitives.tsx";\nconst meta = { component: B, args: { title: "a", busy: true } };\nconst r = () => <B tone="danger" disabled />;',
  );
  assert.deepEqual([...story.imported], ["B", "Props"].map((n) => (n === "B" ? "Button" : n)));
  for (const name of ["title", "busy", "tone", "disabled", "component", "args"]) assert.ok(story.mentioned.has(name), name);
});

test("a new finding fails and lists it", () => {
  const { io, lines } = setup({ Chip: { "no-story": 1 } });
  const code = run([], { ...io, findings: [finding("Chip", "no-story"), finding("Tag", "no-story", "src/controls.tsx")] });
  assert.equal(code, 1);
  assert.ok(lines.err.some((m) => m.includes("Tag: no-story went from 0 to 1")));
});

test("a finding the baseline allows passes", () => {
  const { io } = setup({ Chip: { "no-story": 1 } });
  assert.equal(run([], { ...io, findings: [finding("Chip", "no-story")] }), 0);
});

test("a fixed finding fails until the baseline shrinks, and --update shrinks it", () => {
  const { io, baseline } = setup({ Chip: { "no-story": 1 }, Tag: { "no-story": 1 } });
  assert.equal(run([], { ...io, findings: [finding("Chip", "no-story")] }), 1);
  assert.equal(run(["--update"], { ...io, findings: [finding("Chip", "no-story")] }), 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(baseline, "utf8")), { Chip: { "no-story": 1 } });
  assert.equal(run(["--update"], { ...io, findings: [] }), 0);
  assert.equal(fs.existsSync(baseline), false);
});

test("--update never grows the baseline", () => {
  const { io, baseline } = setup({ Chip: { "no-story": 1 } });
  assert.equal(run(["--update"], { ...io, findings: [finding("Chip", "no-story"), finding("Tag", "no-story")] }), 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(baseline, "utf8")), { Chip: { "no-story": 1 } });
});

test("--init refuses to overwrite a baseline", () => {
  const { io } = setup({ Chip: { "no-story": 1 } });
  assert.equal(run(["--init"], { ...io, findings: [] }), 1);
});

test("counts and comparison are per component and rule", () => {
  const current = count([finding("A", "undocumented-prop", "x"), finding("A", "undocumented-prop", "y")]);
  assert.deepEqual(current, { A: { "undocumented-prop": 2 } });
  assert.deepEqual(compare({ A: { "undocumented-prop": 1 } }, current).grown, [
    { key: "A", rule: "undocumented-prop", was: 1, is: 2 },
  ]);
});

test("screenshots over 300 KB or a missing directory fail the budget", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ui-shots-"));
  fs.writeFileSync(path.join(dir, "small.png"), Buffer.alloc(10));
  assert.deepEqual(audit(dir).problems, []);
  fs.writeFileSync(path.join(dir, "big.png"), Buffer.alloc(EACH_BYTES + 1));
  assert.equal(audit(dir).problems.length, 1);
  assert.equal(audit(path.join(dir, "missing")).problems.length, 1);
});
