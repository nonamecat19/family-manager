import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { COLOR_FN, moduleBuild } = require("./css-runtime.js");
const here = path.dirname(fileURLToPath(import.meta.url));
const app = createRequire(path.resolve(here, "../../../apps/finance/package.json"));
const cssRoot = path.resolve(path.dirname(app.resolve("react-native-css")), "../..");
const colorRequire = createRequire(path.join(cssRoot, "package.json"));
const colorBarrel = fileURLToPath(import.meta.resolve("colorjs.io/fn", pathToFileURL(path.join(cssRoot, "package.json")).href));

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === pathToFileURL(COLOR_FN).href && specifier.startsWith("./")) {
      return nextResolve(specifier, { ...context, parentURL: pathToFileURL(colorBarrel).href });
    }
    return nextResolve(specifier, context);
  },
});

test("the colour shim exports exactly what the react-native-css color-mix runtime imports", async () => {
  const source = fs.readFileSync(path.join(cssRoot, "dist/module/native/styles/functions/color-mix.js"), "utf8");
  const [, list] = source.match(/import \{([^}]+)\} from "colorjs\.io\/fn";/) ?? [];
  assert.ok(list, "color-mix.js no longer imports colorjs.io/fn; revisit packages/config/metro/css-runtime.js");
  const imported = list.split(",").map((name) => name.trim().split(/\s+as\s+/)[0]).sort();
  const shim = Object.keys(await import(pathToFileURL(COLOR_FN).href)).sort();
  assert.deepEqual(shim, imported);
});

test("the colour shim re-exports the same functions as colorjs.io/fn", async () => {
  const full = await import(pathToFileURL(colorBarrel).href);
  const shim = await import(pathToFileURL(COLOR_FN).href);
  for (const name of Object.keys(shim)) assert.equal(shim[name], full[name], name);
  for (const space of [shim.sRGB, shim.P3, shim.OKLab, shim.OKLCH, shim.HSL, shim.Lab, shim.LCH]) shim.ColorSpace.register(space);
  const options = { space: "oklab", outputSpace: "srgb", premultiplied: true };
  const viaShim = shim.mix(shim.parse("#8c491a"), shim.parse("#f5ead8"), 0.5, options);
  const viaFull = full.mix(full.parse("#8c491a"), full.parse("#f5ead8"), 0.5, options);
  assert.deepEqual(viaShim.coords, viaFull.coords);
});

test("every react-native-css build file maps to the single ES module build", () => {
  const commonjs = path.join(cssRoot, "dist/commonjs/native-internal/index.js");
  assert.equal(moduleBuild(commonjs), path.join(cssRoot, "dist/module/native-internal/index.js"));
  const component = path.join(cssRoot, "src/components/FlatList.tsx");
  assert.equal(moduleBuild(component), path.join(cssRoot, "dist/module/components/FlatList.js"));
  assert.equal(moduleBuild(path.join(cssRoot, "dist/module/index.js")), null);
  assert.ok(colorRequire.resolve("colorjs.io/dist/color-fn.cjs"));
});
