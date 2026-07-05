import { writeFileSync } from "node:fs";

import { presetFiles, renderPreset } from "./tailwind.ts";

for (const [file, build] of Object.entries(presetFiles)) {
  writeFileSync(new URL(`../../config/${file}`, import.meta.url), renderPreset(build()));
}
