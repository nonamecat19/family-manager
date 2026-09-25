import assert from "node:assert/strict";
import { globSync } from "node:fs";
import Module, { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";

import main from "../.rnstorybook/main.ts";

const app = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);

type Loader = (request: string, parent: unknown, isMain: boolean) => unknown;

function metroOptions(): { config: unknown; options: Record<string, unknown> } {
  const mod = Module as unknown as { _load: Loader };
  const original = mod._load;
  const captured: { config: unknown; options: Record<string, unknown> } = { config: null, options: {} };
  const base = { marker: "createMetroConfig" };
  mod._load = (request, parent, isMain) => {
    if (request === "@storybook/react-native/metro/withStorybook") {
      return {
        withStorybook: (config: unknown, options: Record<string, unknown>) => {
          captured.config = config;
          captured.options = options;
          return config;
        },
      };
    }
    if (request === "@fm/config/metro.config.cjs") return { createMetroConfig: () => base };
    return original(request, parent, isMain);
  };
  try {
    const file = path.join(app, "metro.config.js");
    delete require.cache[file];
    require(file);
  } finally {
    mod._load = original;
  }
  return captured;
}

test("stories come from @fm/ui only", () => {
  const stories = main.stories as string[];
  assert.equal(stories.length, 1);
  const [glob = ""] = stories;
  const root = path.resolve(app, ".rnstorybook", glob.slice(0, glob.indexOf("**")));
  assert.equal(root, path.resolve(app, "../../packages/ui/src"));
  assert.ok(globSync("**/*.stories.tsx", { cwd: root }).length > 0);
});

test("metro wraps the shared NativeWind config and opens no extra server", () => {
  process.env.STORYBOOK_WS_HOST = "192.0.2.1";
  const { config, options } = metroOptions();
  assert.deepEqual(config, { marker: "createMetroConfig" });
  assert.equal(options.enabled, true);
  assert.equal(options.experimental_mcp, false);
  assert.equal(options.websockets, undefined);
  assert.equal(process.env.STORYBOOK_DISABLE_TELEMETRY, "true");
  assert.equal(process.env.STORYBOOK_SERVER, "false");
  assert.equal(process.env.STORYBOOK_WS_HOST, undefined);
});
