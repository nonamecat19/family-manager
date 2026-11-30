const fs = require("node:fs");
const path = require("node:path");

const PACKAGE = `${path.sep}react-native-css${path.sep}`;
const MODULE = `${PACKAGE}dist${path.sep}module${path.sep}`;
const BUILDS = [
  [`${PACKAGE}dist${path.sep}commonjs${path.sep}`, (rest) => rest],
  [`${PACKAGE}src${path.sep}components${path.sep}`, (rest) => path.join("components", rest.replace(/\.tsx?$/, ".js"))],
];
const COLOR_FN = path.join(__dirname, "slim", "colorjs-fn.js");
const COLOR_FN_BARREL = `${path.sep}colorjs.io${path.sep}src${path.sep}index-fn.js`;

function moduleBuild(filePath) {
  for (const [marker, map] of BUILDS) {
    const index = filePath.lastIndexOf(marker);
    if (index === -1) continue;
    const candidate = filePath.slice(0, index) + MODULE + map(filePath.slice(index + marker.length));
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function withCssRuntime(resolve) {
  let colorBarrel = null;
  return (context, moduleName, platform) => {
    if (context.originModulePath === COLOR_FN && colorBarrel) {
      return resolve({ ...context, originModulePath: colorBarrel }, moduleName, platform);
    }
    const resolution = resolve(context, moduleName, platform);
    if (resolution?.type !== "sourceFile") return resolution;
    if (context.originModulePath.includes(MODULE) && resolution.filePath.endsWith(COLOR_FN_BARREL)) {
      colorBarrel = resolution.filePath;
      return { type: "sourceFile", filePath: COLOR_FN };
    }
    const replacement = moduleBuild(resolution.filePath);
    return replacement ? { type: "sourceFile", filePath: replacement } : resolution;
  };
}

module.exports = { COLOR_FN, COLOR_FN_BARREL, moduleBuild, withCssRuntime };
