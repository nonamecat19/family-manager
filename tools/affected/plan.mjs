import fs from "node:fs";
import path from "node:path";

export const DEVELOPER_TOOL_APPS = ["storybook"];

export const FULL_FILES = new Map([
  ["package.json", "root manifest"],
  ["pnpm-lock.yaml", "lockfile"],
  ["pnpm-workspace.yaml", "workspace definition"],
  ["turbo.json", "turbo task graph"],
  [".npmrc", "package manager settings"],
  ["go.work", "Go workspace"],
  ["go.work.sum", "Go workspace sums"],
  ["justfile", "task runner"],
  [".gitignore", "ignore rules decide what turbo and the perf cache hash"],
  [".golangci.yml", "Go lint configuration"],
  [".dockerignore", "docker build context"],
  [".sops.yaml", "secret encryption rules"],
]);

export const FULL_PATTERNS = [
  [/^packages\/config\//, "packages/config is shared by every package and app"],
  [/^tools\//, "repo tooling"],
  [/^libs\/proto\//, "contract source; regeneration decides the blast radius"],
  [/^\.github\//, "CI configuration"],
  [/^infra\//, "deploy configuration"],
  [/^docker-compose[^/]*\.ya?ml$/, "runtime topology"],
  [/^docs\/performance\//, "performance budgets or baselines"],
  [/^(tsconfig[^/]*\.json|(babel|metro|tailwind|postcss)\.config\.[^/]+|\.nvmrc|\.node-version)$/, "root build configuration"],
  [/^patches\//, "dependency patches"],
];

export const DOC_PATTERNS = [
  /^docs\//,
  /^[^/]+\.md$/,
  /^\.agents\//,
  /^\.codex\//,
  /^\.maestro\//,
  /^\.idea\//,
  /^\.mcp\.json$/,
  /^\.env\.example$/,
];

const UI = "pkg:@fm/ui";
const UI_DIR = "packages/ui";
const UI_NO_VISUAL = new Set(["packages/ui/eslint.config.mjs", "packages/ui/vitest.config.ts"]);
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/;
const STORY_FILE = /\.stories\.[jt]sx?$/;
const SCREENSHOT = /^packages\/ui\/visual\/__screenshots__\/(.+)-(light|dark)-(phone|desktop)\.png$/;
const GO_TYPES = new Set(["service", "golib", "gomodule"]);
const RESOLVE_SUFFIXES = [
  "", ".ts", ".tsx", ".web.ts", ".web.tsx", ".native.ts", ".native.tsx", ".ios.ts", ".ios.tsx",
  ".android.ts", ".android.tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css",
];
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"']+)["']/g;

export function globToRegExp(glob) {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      out += glob[i + 2] === "/" ? "(?:.*/)?" : ".*";
      i += glob[i + 2] === "/" ? 2 : 1;
    } else if (c === "*") out += "[^/]*";
    else if (c === "?") out += "[^/]";
    else if (c === "{") {
      const end = glob.indexOf("}", i);
      out += `(?:${glob.slice(i + 1, end).split(",").map((part) => part.replace(/[.+^$()|[\]\\]/g, "\\$&")).join("|")})`;
      i = end;
    } else out += c.replace(/[.+^$()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

export function ownerOf(file, dirs) {
  let best = null;
  for (const dir of dirs) {
    if ((file === dir || file.startsWith(`${dir}/`)) && (best === null || dir.length > best.length)) best = dir;
  }
  return best;
}

function edgeIndex(edges, direction) {
  const index = new Map();
  for (const edge of edges) {
    if (edge.rel !== "DEPENDS_ON") continue;
    const [key, value] = direction === "back" ? [edge.to, edge.from] : [edge.from, edge.to];
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(value);
  }
  return index;
}

function closure(edges, starts, direction) {
  const index = edgeIndex(edges, direction);
  const seen = new Set(starts);
  const queue = [...starts];
  while (queue.length) {
    for (const next of index.get(queue.shift()) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}

export function dependents(edges, starts) {
  return closure(edges, starts, "back");
}

export function dependencies(edges, starts) {
  return closure(edges, starts, "forward");
}

export function rootInputs(turbo, files) {
  const packages = new Set();
  const everywhere = [];
  for (const [key, task] of Object.entries(turbo.tasks ?? {})) {
    const patterns = (task.inputs ?? []).filter((input) => input.startsWith("$TURBO_ROOT$/")).map((input) => globToRegExp(input.slice("$TURBO_ROOT$/".length)));
    const hits = files.filter((file) => patterns.some((pattern) => pattern.test(file)));
    if (!hits.length) continue;
    if (key.includes("#")) packages.add(key.slice(0, key.lastIndexOf("#")));
    else everywhere.push(`${hits[0]}: read by every package's ${key} task`);
  }
  const global = (turbo.globalDependencies ?? []).map(globToRegExp);
  for (const file of files) if (global.some((pattern) => pattern.test(file))) everywhere.push(`${file}: turbo global dependency`);
  return { packages: [...packages].sort(), everywhere };
}

export function importGraph(sources, known) {
  const importers = new Map();
  for (const [file, text] of sources) {
    const dir = path.posix.dirname(file);
    for (const match of text.matchAll(IMPORT)) {
      const spec = match[1];
      if (!spec.startsWith(".")) continue;
      const base = path.posix.normalize(path.posix.join(dir, spec));
      const candidates = [...RESOLVE_SUFFIXES.map((suffix) => base + suffix), ...RESOLVE_SUFFIXES.slice(1).map((suffix) => `${base}/index${suffix}`)];
      for (const target of candidates) {
        if (!known.has(target)) continue;
        if (!importers.has(target)) importers.set(target, new Set());
        importers.get(target).add(file);
      }
    }
  }
  return importers;
}

export function affectedStoryFiles(changed, sources) {
  const known = new Set([...sources.keys(), ...changed]);
  const importers = importGraph(sources, known);
  const seen = new Set(changed);
  const queue = [...changed];
  while (queue.length) {
    for (const next of importers.get(queue.shift()) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return [...seen].filter((file) => STORY_FILE.test(file)).sort();
}

export function storyIds(index, storyFiles, packageDir = UI_DIR) {
  const wanted = new Set(storyFiles);
  return Object.values(index.entries ?? {})
    .filter((entry) => entry.type === "story" && wanted.has(path.posix.join(packageDir, entry.importPath)))
    .map((entry) => entry.id)
    .sort();
}

export function screenshotIds(files) {
  return [...new Set(files.map((file) => SCREENSHOT.exec(file)?.[1]).filter(Boolean))].sort();
}

export function grepFor(ids) {
  return `(^|\\s)(${ids.map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\s`;
}

export function plan(files, context) {
  const reasons = [...(context.reasons ?? [])];
  const docs = [];
  const tools = new Set();
  const ts = new Set();
  const goDirs = new Set();
  const uiFiles = [];
  const packageDirs = context.packages.map((item) => item.dir);
  const goModuleDirs = context.goModules.map((item) => item.dir);
  const byDir = new Map(context.packages.map((item) => [item.dir, item]));
  for (const file of files) {
    if (FULL_FILES.has(file)) {
      reasons.push(`${file}: ${FULL_FILES.get(file)}`);
      continue;
    }
    const full = FULL_PATTERNS.find(([pattern]) => pattern.test(file));
    if (full) {
      reasons.push(`${file}: ${full[1]}`);
      if (file.startsWith("tools/")) tools.add(file.split("/").slice(0, 2).join("/"));
      continue;
    }
    if (DOC_PATTERNS.some((pattern) => pattern.test(file))) {
      docs.push(file);
      continue;
    }
    const packageDir = ownerOf(file, packageDirs);
    const goDir = ownerOf(file, goModuleDirs);
    if (!packageDir && !goDir) {
      reasons.push(`${file}: no rule decides what it affects`);
      continue;
    }
    if (packageDir) {
      ts.add(byDir.get(packageDir).id);
      if (packageDir === UI_DIR) uiFiles.push(file);
    }
    if (goDir) goDirs.add(goDir);
  }
  const extra = rootInputs(context.turbo, files);
  reasons.push(...extra.everywhere);
  const allApps = [...context.perfApps].sort();
  if (reasons.length) {
    return {
      full: true, reasons, docs, tools: [...tools].sort(),
      turbo: { all: true, filters: [] },
      go: { all: true, modules: [] },
      perf: allApps,
      visual: { mode: "all", why: "full run", storyFiles: [], screenshotIds: [] },
    };
  }
  const names = new Map(context.packages.map((item) => [item.id, item.name]));
  const filters = [...[...ts].sort().map((id) => `...${names.get(id)}`), ...extra.packages.filter((name) => ![...ts].some((id) => names.get(id) === name))];
  const goById = new Map(context.goModules.filter((item) => item.id).map((item) => [item.id, item.dir]));
  const touchedGo = context.goModules.filter((item) => goDirs.has(item.dir));
  const unmapped = touchedGo.filter((item) => !item.id);
  const goNodes = new Set(context.graph.nodes.filter((node) => GO_TYPES.has(node.type)).map((node) => node.id));
  const go = unmapped.length
    ? { all: true, modules: [], why: `${unmapped.map((item) => item.dir).join(", ")} has no graph node` }
    : { all: false, modules: [...dependents(context.graph.edges, touchedGo.map((item) => item.id))].filter((id) => goNodes.has(id) && goById.has(id)).map((id) => goById.get(id)).sort() };
  const appIds = new Map(context.graph.nodes.filter((node) => node.type === "app").map((node) => [node.id, path.posix.basename(node.props.dir)]));
  const perf = [...dependents(context.graph.edges, [...ts])].filter((id) => appIds.has(id)).map((id) => appIds.get(id)).filter((name) => context.perfApps.includes(name)).sort();
  const uiDependencies = [...dependencies(context.graph.edges, [UI])].filter((id) => id !== UI && ts.has(id));
  let visual = { mode: "none", why: "no @fm/ui input changed", storyFiles: [], screenshotIds: [] };
  if (uiDependencies.length) {
    visual = { mode: "all", why: `${uiDependencies.join(", ")} feeds every story`, storyFiles: [], screenshotIds: [] };
  } else if (uiFiles.length) {
    const source = [];
    const other = [];
    for (const file of uiFiles) {
      if (TEST_FILE.test(file) || UI_NO_VISUAL.has(file)) continue;
      if (file.startsWith(`${UI_DIR}/src/`)) source.push(file);
      else if (SCREENSHOT.test(file)) continue;
      else other.push(file);
    }
    const shots = screenshotIds(uiFiles);
    if (other.length) visual = { mode: "all", why: `${other[0]} is outside packages/ui/src`, storyFiles: [], screenshotIds: [] };
    else if (source.length || shots.length) {
      visual = { mode: "stories", why: "stories that import a changed file", storyFiles: affectedStoryFiles(source, context.uiSources ?? new Map()), screenshotIds: shots, changedSources: source };
    } else visual = { mode: "none", why: "only @fm/ui tests or lint config changed", storyFiles: [], screenshotIds: [] };
  }
  return {
    full: false, reasons, docs, tools: [],
    turbo: { all: false, filters },
    go,
    perf,
    visual,
  };
}

function goModules(root, graph) {
  const text = fs.readFileSync(path.join(root, "go.work"), "utf8");
  const dirs = [];
  const block = text.match(/^use\s*\(([\s\S]*?)\)/m);
  for (const line of (block ? block[1] : "").split("\n")) {
    const dir = line.replace(/\/\/.*$/, "").trim();
    if (dir) dirs.push(dir);
  }
  for (const match of text.matchAll(/^use\s+([^\s(]+)/gm)) dirs.push(match[1]);
  const byDir = new Map(graph.nodes.filter((node) => ["service", "golib", "gomodule"].includes(node.type) && node.props?.dir).map((node) => [node.props.dir, node.id]));
  return dirs.map((dir) => path.posix.normalize(dir.replace(/^\.\//, ""))).map((dir) => ({ dir, id: byDir.get(dir) ?? null }));
}

function uiSources(root) {
  const sources = new Map();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const relative = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(relative);
      else if (/\.[cm]?[jt]sx?$/.test(entry.name)) sources.set(relative, fs.readFileSync(path.join(root, relative), "utf8"));
    }
  };
  walk("packages/ui/src");
  return sources;
}

export function loadContext(root, reasons = []) {
  const graph = JSON.parse(fs.readFileSync(path.join(root, "docs/graph/graph.json"), "utf8"));
  const packages = graph.nodes
    .filter((node) => (node.type === "app" || node.type === "package") && node.props?.dir && fs.existsSync(path.join(root, node.props.dir, "package.json")))
    .map((node) => ({ id: node.id, dir: node.props.dir, name: JSON.parse(fs.readFileSync(path.join(root, node.props.dir, "package.json"), "utf8")).name }));
  const perfApps = fs.readdirSync(path.join(root, "apps")).filter((name) => !DEVELOPER_TOOL_APPS.includes(name) && fs.existsSync(path.join(root, "apps", name, "app.config.js"))).sort();
  const turbo = JSON.parse(fs.readFileSync(path.join(root, "turbo.json"), "utf8"));
  return { graph, packages, goModules: goModules(root, graph), perfApps, turbo, uiSources: uiSources(root), reasons };
}
