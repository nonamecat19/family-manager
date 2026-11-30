const path = require("node:path");
const { createMetroConfig } = require("@fm/config/metro.config.cjs");

const config = createMetroConfig(__dirname, { slim: true });

const DEV_ONLY = new Set(["expo/devtools", "react-native-reanimated/scripts/validate-worklets-version"]);

const webColors = require.resolve("@react-native/normalize-colors", {
  paths: [path.dirname(require.resolve("react-native-web/package.json", { paths: [__dirname] }))],
});

const reanimatedStub = path.join(__dirname, "metro", "reanimated.js");

const resolveSlim = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (!context.dev && DEV_ONLY.has(moduleName)) return { type: "empty" };
  if (platform !== "web" && /^react-native-reanimated($|\/)/.test(moduleName)) {
    return { type: "sourceFile", filePath: reanimatedStub };
  }
  if (platform === "web" && moduleName === "@react-native/normalize-colors") {
    return { type: "sourceFile", filePath: webColors };
  }
  return resolveSlim(context, moduleName, platform);
};

module.exports = config;
