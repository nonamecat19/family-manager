import { defineConfig } from "@playwright/test";

const port = 6199;

export default defineConfig({
  testDir: ".",
  testMatch: "stories.spec.ts",
  snapshotPathTemplate: "{testDir}/__screenshots__/{arg}{ext}",
  fullyParallel: true,
  reporter: [["list"]],
  expect: { toHaveScreenshot: { animations: "disabled", threshold: 0, maxDiffPixels: 0 } },
  use: { baseURL: `http://127.0.0.1:${port}`, deviceScaleFactor: 1, colorScheme: "light" },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  webServer: { command: "node serve.mjs", cwd: import.meta.dirname, port, env: { PORT: String(port) } },
});
