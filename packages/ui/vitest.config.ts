import path from "node:path";
import { fileURLToPath } from "node:url";

import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const known = ["chromium", "webkit"] as const;
type Browser = (typeof known)[number];
const requested = (process.env.UI_TEST_BROWSERS ?? "chromium,webkit").split(",").map((name) => name.trim());
const unknown = requested.filter((name) => !known.includes(name as Browser));
if (unknown.length > 0) throw new Error(`UI_TEST_BROWSERS: unknown browser ${unknown.join(", ")}`);
const browsers = requested as Browser[];

export default defineConfig({
  test: {
    projects: [
      {
        optimizeDeps: { include: ["react-native-css-interop/jsx-runtime", "react-native-css-interop/dist/runtime/components"] },
        plugins: [storybookTest({ configDir: path.join(dirname, ".storybook") })],
        test: {
          name: "storybook",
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
