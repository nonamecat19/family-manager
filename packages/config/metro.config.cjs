const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");
const { withSlimBarrels } = require("./metro/slim.js");

function createMetroConfig(projectRoot, options = {}) {
  const { cssEntry = "./global.css", slim = false } = typeof options === "string" ? { cssEntry: options } : options;
  const workspaceRoot = path.resolve(projectRoot, "../..");
  const config = getDefaultConfig(projectRoot);

  config.watchFolders = [workspaceRoot];

  config.resolver.nodeModulesPaths = [
    path.resolve(projectRoot, "node_modules"),
    path.resolve(workspaceRoot, "node_modules"),
  ];

  config.resolver.unstable_enablePackageExports = true;

  config.transformer.minifierConfig = {
    ...config.transformer.minifierConfig,
    output: { ...config.transformer.minifierConfig?.output, ascii_only: false },
  };

  const result = withNativeWind(config, { input: cssEntry });
  if (!slim) return result;

  const resolveRequest = result.resolver.resolveRequest;
  result.resolver.resolveRequest = withSlimBarrels(projectRoot, (context, moduleName, platform) =>
    (resolveRequest ?? context.resolveRequest)(context, moduleName, platform),
  );
  return result;
}

module.exports = { createMetroConfig };
