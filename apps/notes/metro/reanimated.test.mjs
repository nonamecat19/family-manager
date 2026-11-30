import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, "..");
const workspaceRoot = path.resolve(appRoot, "../..");

const STYLED_SOURCES = [
  path.join(appRoot, "app"),
  path.join(appRoot, "components"),
  path.join(appRoot, "providers"),
  path.join(workspaceRoot, "packages/ui/src"),
];
const SKIP = /\.(test|spec|stories)\.[cm]?[jt]sx?$|\.d\.ts$/;
const ANIMATED_UTILITY = /(?<![\w-])(?:animate-[\w[\]-]+|will-change-animation|transition(?:-[\w[\]-]+)?(?![\w-])|duration-[\w[\]-]+|ease-[\w[\]-]+|delay-[\w[\]-]+|\[(?:animation|transition)[\w-]*:)/;

function sources(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sources(file);
    return /\.[cm]?[jt]sx?$/.test(entry.name) && !SKIP.test(entry.name) ? [file] : [];
  });
}

test("the reanimated stand-in fails loudly when something reaches it", () => {
  assert.throws(() => require("./reanimated.js"), /react-native-reanimated is left out of the notes native bundle/);
});

test("nothing notes renders asks NativeWind for an animation or a transition", () => {
  const found = STYLED_SOURCES.flatMap(sources).flatMap((file) =>
    fs
      .readFileSync(file, "utf8")
      .split("\n")
      .flatMap((line, index) => (ANIMATED_UTILITY.test(line) ? [`${path.relative(workspaceRoot, file)}:${index + 1}: ${line.trim()}`] : [])),
  );
  assert.deepEqual(found, []);
});
