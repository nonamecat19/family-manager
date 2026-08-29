const { createMetroConfig } = require("@fm/config/metro.config.cjs");

module.exports = createMetroConfig(__dirname, { slim: true });
