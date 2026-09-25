const path = require("node:path");

process.env.STORYBOOK_DISABLE_TELEMETRY = "true";
process.env.STORYBOOK_SERVER = "false";
delete process.env.STORYBOOK_WS_HOST;

const { withStorybook } = require("@storybook/react-native/metro/withStorybook");
const { createMetroConfig } = require("@fm/config/metro.config.cjs");

module.exports = withStorybook(createMetroConfig(__dirname), {
  enabled: true,
  configPath: path.resolve(__dirname, ".rnstorybook"),
  experimental_mcp: false,
});
