import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import { storybookReactNativeWeb } from "@storybook/react-native-web-vite/vite-plugin";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig, type Plugin } from "vitest/config";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const known = ["chromium", "webkit"] as const;
type Browser = (typeof known)[number];
const requested = (process.env.UI_TEST_BROWSERS ?? "chromium,webkit").split(",").map((name) => name.trim());
const unknown = requested.filter((name) => !known.includes(name as Browser));
if (unknown.length > 0) throw new Error(`UI_TEST_BROWSERS: unknown browser ${unknown.join(", ")}`);
const browsers = requested as Browser[];
const schemes = ["light", "dark"] as const;
const cssComponents = path.join(path.dirname(require.resolve("react-native-css/package.json")), "dist/module/components");
const cssRuntime = [
  "react-native-css",
  "react-native-css/components",
  ...readdirSync(cssComponents)
    .filter((file) => /^[A-Z]\w*\.js$/.test(file))
    .map((file) => `react-native-css/components/${file.slice(0, -3)}`),
];

function withoutPlay(): Plugin {
  return {
    name: "fm-pseudo-without-play",
    enforce: "pre",
    transform(code, id) {
      if (!/\.stories\.tsx$/.test(id) || id.includes("/longText/")) return null;
      const names = [...code.matchAll(/^\s*export (?:const (\w+)|default (\w+);)/gm)].map((match) => match[1] ?? match[2]);
      if (names.length === 0) return null;
      return { code: `${code}\nfor (const story of [${names.join(", ")}]) if (story && typeof story === "object") delete story.play;\n`, map: null };
    },
  };
}

const workers = Number(process.env.UI_TEST_WORKERS ?? 2);
if (!Number.isInteger(workers) || workers < 1) throw new Error(`UI_TEST_WORKERS: expected a positive integer, got ${process.env.UI_TEST_WORKERS}`);

export default defineConfig({
  test: {
    maxWorkers: workers,
    projects: [
      { test: { name: "unit", include: ["src/**/*.test.ts"], environment: "node" } },
      {
        optimizeDeps: { force: true },
        plugins: [storybookReactNativeWeb()],
        resolve: {
          alias: {
            "react-native": "react-native-web",
            "@react-native/assets-registry/registry": require.resolve("react-native-web/dist/modules/AssetRegistry/index.js"),
          },
        },
        test: {
          name: "editor",
          include: ["src/**/*.browser.test.tsx"],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: browsers.map((browser) => ({ browser })),
          },
        },
      },
      ...schemes.map((scheme) => ({
      optimizeDeps: { force: true, include: cssRuntime, exclude: ["react-native-safe-area-context"] },
      plugins: [storybookTest({ configDir: path.join(dirname, ".storybook"), initialGlobals: { scheme } })],
      test: {
        name: scheme,
        browser: {
          enabled: true,
          headless: true,
          provider: playwright(),
          instances: browsers.map((browser) => ({ browser })),
        },
      },
    })),
      {
        optimizeDeps: { force: true, include: cssRuntime, exclude: ["react-native-safe-area-context"] },
        plugins: [withoutPlay(), storybookTest({ configDir: path.join(dirname, ".storybook"), initialGlobals: { scheme: "light", locale: "pseudo" } })],
        test: {
          name: "pseudo",
          provide: { "storybook/test-provided": { a11y: false } },
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: browsers.map((browser) => ({ browser })),
          },
        },
      },
    ],
  },
});
