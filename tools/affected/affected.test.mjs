import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import { affectedStoryFiles, globToRegExp, grepFor, loadContext, plan, rootInputs, screenshotIds, storyIds } from "./plan.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const repo = loadContext(ROOT);
const allApps = repo.perfApps;

function affected(...files) {
  return plan(files, repo);
}

test("a docs-only change runs only the always-on checks", () => {
  const result = affected("docs/adr/0001-x.md", "AGENTS.md", "docs/backlog/0001.json", ".maestro/flows/notes/a.yaml");
  assert.equal(result.full, false);
  assert.deepEqual(result.turbo.filters, []);
  assert.equal(result.go.all, false);
  assert.deepEqual(result.go.modules, []);
  assert.deepEqual(result.perf, []);
  assert.equal(result.visual.mode, "none");
  assert.equal(result.docs.length, 4);
});

test("an app-only change checks that app and nothing it does not feed", () => {
  const result = affected("apps/notes/app/_layout.tsx");
  assert.equal(result.full, false);
  assert.deepEqual(result.turbo.filters, ["...@fm/app-notes", "@fm/theme"], "@fm/theme#test reads apps/*/app/_layout.tsx");
  assert.deepEqual(result.go.modules, []);
  assert.deepEqual(result.perf, ["notes"]);
  assert.equal(result.visual.mode, "none");
});

test("a @fm/ui component change checks every app bundle and only the stories that render it", () => {
  const result = affected("packages/ui/src/actions/Fab.tsx");
  assert.equal(result.full, false);
  assert.deepEqual(result.turbo.filters, ["...@fm/ui", "@fm/i18n"], "@fm/i18n#test reads packages/ui/src/**");
  assert.deepEqual(result.perf, allApps.filter((name) => name !== "tui"));
  assert.equal(result.visual.mode, "stories");
  assert.ok(result.visual.storyFiles.includes("packages/ui/src/actions/Fab.stories.tsx"));
  assert.ok(result.visual.storyFiles.some((file) => file.startsWith("packages/ui/src/shell/")), "AppShell imports Fab, so shell stories are affected");
  assert.ok(!result.visual.storyFiles.includes("packages/ui/src/actions/Chip.stories.tsx"));
});

test("a @fm/ui core file reaches every story through the import graph", () => {
  const result = affected("packages/ui/src/theme.tsx");
  const stories = [...repo.uiSources.keys()].filter((file) => /\.stories\.tsx?$/.test(file));
  assert.equal(result.visual.mode, "stories");
  assert.ok(result.visual.storyFiles.length >= stories.length * 0.9, `${result.visual.storyFiles.length} of ${stories.length}`);
});

test("a package @fm/ui depends on runs every story", () => {
  const result = affected("packages/theme/src/tokens.ts");
  assert.equal(result.visual.mode, "all");
  assert.ok(result.turbo.filters.includes("...@fm/theme"));
});

test("@fm/ui tests and lint config do not need screenshots", () => {
  assert.equal(affected("packages/ui/src/actions/pressA11y.browser.test.tsx").visual.mode, "none");
  assert.equal(affected("packages/ui/eslint.config.mjs").visual.mode, "none");
  assert.equal(affected("packages/ui/.storybook/preview.tsx").visual.mode, "all");
});

test("a re-recorded screenshot re-runs its story", () => {
  const result = affected("packages/ui/visual/__screenshots__/actions-fab--default-dark-phone.png");
  assert.equal(result.visual.mode, "stories");
  assert.deepEqual(result.visual.screenshotIds, ["actions-fab--default"]);
});

test("a Go library change tests the library and every module that depends on it", () => {
  const result = affected("libs/go/logger/logger.go");
  assert.equal(result.go.all, false);
  assert.ok(result.go.modules.includes("libs/go/logger"));
  assert.ok(result.go.modules.includes("services/notes"));
  assert.ok(result.go.modules.includes("libs/go/rpc"));
  assert.deepEqual(result.turbo.filters, []);
  assert.deepEqual(result.perf, []);
});

test("a service change tests only that service", () => {
  const result = affected("services/notes/internal/handler/handler.go");
  assert.deepEqual(result.go.modules, ["services/notes"]);
});

test("files a task reads through $TURBO_ROOT$ select that task's package", () => {
  assert.ok(affected("apps/finance/global.css").turbo.filters.includes("@fm/theme"));
  const topics = affected("services/notifications/internal/topics/topics.go");
  assert.ok(topics.turbo.filters.includes("@fm/i18n"));
  assert.deepEqual(topics.go.modules, ["services/notifications"]);
});

for (const file of [
  "pnpm-lock.yaml", "package.json", "turbo.json", "go.work", "justfile", ".npmrc", "pnpm-workspace.yaml",
  "packages/config/theme.css", "tools/perf/apps.py", "libs/proto/notes/v1/notes.proto", ".github/workflows/verify.yml",
  "docs/performance/app-baseline-v1.json", "services/Dockerfile", "infra/x.yaml", "docker-compose.yml", "brand-new-root-file.txt",
]) {
  test(`${file} cannot be decided, so everything runs`, () => {
    const result = affected("apps/notes/app/_layout.tsx", file);
    assert.equal(result.full, true);
    assert.ok(result.reasons.some((reason) => reason.startsWith(file)), result.reasons.join("; "));
    assert.equal(result.turbo.all, true);
    assert.equal(result.go.all, true);
    assert.deepEqual(result.perf, allApps);
    assert.equal(result.visual.mode, "all");
  });
}

test("a reason passed in by the caller forces a full run", () => {
  const result = plan(["docs/a.md"], { ...repo, reasons: ["graph is stale"] });
  assert.equal(result.full, true);
});

test("a tooling change names the tool directory so its tests run", () => {
  assert.deepEqual(affected("tools/affected/plan.mjs", "tools/perf/apps.py").tools, ["tools/affected", "tools/perf"]);
});

test("a Go module without a graph node tests every module", () => {
  const context = { ...repo, goModules: [...repo.goModules, { dir: "libs/go/fresh", id: null }] };
  const result = plan(["libs/go/fresh/x.go"], context);
  assert.equal(result.go.all, true);
  assert.equal(result.full, false);
});

test("globs follow turbo's syntax", () => {
  assert.ok(globToRegExp("apps/*/global.css").test("apps/notes/global.css"));
  assert.ok(!globToRegExp("apps/*/global.css").test("apps/notes/x/global.css"));
  assert.ok(globToRegExp("packages/ui/src/**").test("packages/ui/src/a/b/c.tsx"));
  assert.ok(globToRegExp("src/**/*.{ts,tsx}").test("src/a.tsx"));
  assert.ok(globToRegExp("src/**/*.{ts,tsx}").test("src/x/y/a.ts"));
  assert.ok(!globToRegExp("src/**/*.{ts,tsx}").test("src/a.css"));
});

test("a global dependency or an input of a task without a package forces a full run", () => {
  const turbo = { globalDependencies: [".env"], tasks: { lint: { inputs: ["$TURBO_ROOT$/shared/*.json"] }, "@x/a#test": { inputs: ["$TURBO_ROOT$/data/**"] } } };
  assert.equal(rootInputs(turbo, [".env"]).everywhere.length, 1);
  assert.equal(rootInputs(turbo, ["shared/a.json"]).everywhere.length, 1);
  assert.deepEqual(rootInputs(turbo, ["data/x/y"]), { packages: ["@x/a"], everywhere: [] });
});

test("story impact follows relative imports, index files and platform variants", () => {
  const sources = new Map([
    ["p/src/a/Leaf.tsx", "export const Leaf = 1;"],
    ["p/src/a/Leaf.web.tsx", "export const Leaf = 2;"],
    ["p/src/a/index.ts", 'export * from "./Leaf";'],
    ["p/src/b/Uses.tsx", 'import {\n  Leaf,\n} from "../a";'],
    ["p/src/b/Uses.stories.tsx", 'import { Uses } from "./Uses.tsx";'],
    ["p/src/c/Other.stories.tsx", 'import { Other } from "./Other";'],
    ["p/src/c/Other.tsx", 'import "react";'],
  ]);
  assert.deepEqual(affectedStoryFiles(["p/src/a/Leaf.web.tsx"], sources), ["p/src/b/Uses.stories.tsx"]);
  assert.deepEqual(affectedStoryFiles(["p/src/c/Other.tsx"], sources), ["p/src/c/Other.stories.tsx"]);
  assert.deepEqual(affectedStoryFiles(["p/src/c/Other.stories.tsx"], sources), ["p/src/c/Other.stories.tsx"]);
  assert.deepEqual(affectedStoryFiles(["p/src/a/Gone.tsx"], sources), []);
});

test("story ids come from the storybook index and the grep matches only those ids", () => {
  const index = { entries: {
    "a--one": { id: "a--one", type: "story", importPath: "./src/A.stories.tsx" },
    "a--one-two": { id: "a--one-two", type: "story", importPath: "./src/B.stories.tsx" },
    "a--docs": { id: "a--docs", type: "docs", importPath: "./src/A.stories.tsx" },
  } };
  assert.deepEqual(storyIds(index, ["packages/ui/src/A.stories.tsx"]), ["a--one"]);
  const grep = new RegExp(grepFor(["a--one"]));
  assert.ok(grep.test("stories.spec.ts a--one light phone"));
  assert.ok(grep.test("a--one dark desktop"));
  assert.ok(!grep.test("stories.spec.ts a--one-two light phone"));
  assert.deepEqual(screenshotIds(["packages/ui/visual/__screenshots__/x--y-light-desktop.png", "packages/ui/visual/__screenshots__/x--y-dark-phone.png"]), ["x--y"]);
});

test("perf targets are the product apps only, never the storybook developer tool", () => {
  assert.deepEqual(repo.perfApps, ["finance", "home", "notes", "recipes", "tasks"]);
});
