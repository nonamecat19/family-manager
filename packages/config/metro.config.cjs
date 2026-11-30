const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");
const { withNativewind } = require("nativewind/metro");
const { withCssRuntime } = require("./metro/css-runtime.js");
const { withSlimBarrels } = require("./metro/slim.js");

function createMetroConfig(projectRoot, options = {}) {
  const { slim = false } = options;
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

  const result = withNativewind(config);
  const resolveRequest = result.resolver.resolveRequest;
  const resolve = (context, moduleName, platform) => (resolveRequest ?? context.resolveRequest)(context, moduleName, platform);
  result.resolver.resolveRequest = withCssRuntime(slim ? withSlimBarrels(projectRoot, resolve) : resolve);
  return result;
}

module.exports = { createMetroConfig };
