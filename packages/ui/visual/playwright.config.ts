import { defineConfig } from "@playwright/test";

const port = 6199;

export default defineConfig({
  testDir: ".",
  testMatch: "stories.spec.ts",
  snapshotPathTemplate: "{testDir}/__screenshots__/{arg}{ext}",
  fullyParallel: true,
  updateSnapshots: "none",
  reporter: [["list"]],
  expect: { toHaveScreenshot: { animations: "disabled", threshold: 0, maxDiffPixels: 0 } },
  use: { baseURL: `http://127.0.0.1:${port}`, deviceScaleFactor: 1, colorScheme: "light" },
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        launchOptions: { args: ["--disable-partial-raster", "--disable-skia-runtime-opts", "--num-raster-threads=1"] },
      },
    },
  ],
  webServer: { command: "node serve.mjs", cwd: import.meta.dirname, port, env: { PORT: String(port) } },
});
