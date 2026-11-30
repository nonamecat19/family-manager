import { createRequire } from "node:module";

import type { StorybookConfig } from "@storybook/react-native-web-vite";

const require = createRequire(import.meta.url);

const config: StorybookConfig = {
  stories: ["../docs/**/*.mdx", "../src/**/*.stories.@(ts|tsx)"],
  addons: ["@storybook/addon-docs", "@storybook/addon-a11y"],
  framework: {
    name: "@storybook/react-native-web-vite",
    options: {
      modulesToTranspile: ["nativewind", "react-native-css", "expo-font", "@expo-google-fonts"],
      pluginReactOptions: {
        exclude: /\/node_modules\/(?!.*\/node_modules\/react-native-safe-area-context\/)(?!react-native-safe-area-context\/)/,
        babel: { presets: ["nativewind/babel"] },
      },
    },
  },
  viteFinal: async (viteConfig) => {
    const { mergeConfig } = await import("vite");
    const tailwind = require("@tailwindcss/postcss");
    return mergeConfig(viteConfig, {
      css: { postcss: { plugins: [tailwind()] } },
      resolve: {
        alias: {
          "@react-native/assets-registry/registry": require.resolve("react-native-web/dist/modules/AssetRegistry/index.js"),
        },
      },
    });
  },
};

export default config;
