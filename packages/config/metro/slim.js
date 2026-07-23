const fs = require("node:fs");
const path = require("node:path");

const PREFIX = "fm-slim:";

const SHIMS = [
  ["connect", "index.js", "connect.js"],
  ["connect", "protocol/index.js", "connect-protocol.js"],
  ["connect", "protocol-connect/index.js", "connect-protocol-connect.js"],
  ["connect-web", "index.js", "connect-web.js"],
  ["protobuf", "wkt/index.js", "protobuf-wkt.js"],
];

function esmRoot(projectRoot, name) {
  const main = require.resolve(name, { paths: [projectRoot] });
  return path.resolve(path.dirname(main), "..", "esm");
}

function realpath(file) {
  try {
    return fs.realpathSync(file);
  } catch {
    return file;
  }
}

function slimMapping(projectRoot) {
  const roots = {
    connect: esmRoot(projectRoot, "@connectrpc/connect"),
    "connect-web": esmRoot(projectRoot, "@connectrpc/connect-web"),
    protobuf: esmRoot(projectRoot, "@bufbuild/protobuf"),
  };
  const barrels = new Map(
    SHIMS.map(([root, barrel, shim]) => [
      realpath(path.join(roots[root], barrel)),
      path.join(__dirname, "slim", shim),
    ]),
  );
  const target = (moduleName) => {
    if (!moduleName.startsWith(PREFIX)) return null;
    const [root, ...rest] = moduleName.slice(PREFIX.length).split("/");
    if (!roots[root]) throw new Error(`unknown slim root in ${moduleName}`);
    return path.join(roots[root], ...rest);
  };
  return { roots, barrels, target };
}

function withSlimBarrels(projectRoot, resolve) {
  const { barrels, target } = slimMapping(projectRoot);
  const seen = new Map();
  const shimFor = (file) => {
    if (!seen.has(file)) seen.set(file, barrels.get(realpath(file)) ?? null);
    return seen.get(file);
  };
  return (context, moduleName, platform) => {
    const direct = target(moduleName);
    if (direct) return { type: "sourceFile", filePath: direct };
    const resolution = resolve(context, moduleName, platform);
    if (resolution?.type !== "sourceFile") return resolution;
    const replacement = shimFor(resolution.filePath);
    return replacement ? { type: "sourceFile", filePath: replacement } : resolution;
  };
}

module.exports = { SHIMS, slimMapping, withSlimBarrels };
