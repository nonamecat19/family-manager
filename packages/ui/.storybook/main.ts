import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import type { StorybookConfig } from "@storybook/react-native-web-vite";

const require = createRequire(import.meta.url);
const tailwindConfig = fileURLToPath(new URL("../tailwind.config.cjs", import.meta.url));

const config: StorybookConfig = {
  stories: ["../docs/**/*.mdx", "../src/**/*.stories.@(ts|tsx)"],
  addons: ["@storybook/addon-docs", "@storybook/addon-a11y"],
  framework: {
    name: "@storybook/react-native-web-vite",
    options: {
      modulesToTranspile: ["nativewind", "react-native-css-interop", "expo-font", "@expo-google-fonts"],
      pluginReactOptions: {
        jsxImportSource: "nativewind",
        babel: { presets: ["nativewind/babel"] },
      },
    },
  },
  viteFinal: async (viteConfig) => {
    const { mergeConfig } = await import("vite");
    const tailwind = require("tailwindcss");
    return mergeConfig(viteConfig, {
      css: { postcss: { plugins: [tailwind(tailwindConfig)] } },
      resolve: {
        alias: {
          "@react-native/assets-registry/registry": require.resolve("react-native-web/dist/modules/AssetRegistry/index.js"),
        },
      },
    });
  },
};

export default config;
