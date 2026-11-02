import { writeFileSync } from "node:fs";

import { presetFiles, renderPreset } from "./tailwind.ts";
import { renderWidgetPalettes } from "./widgets.ts";

for (const [file, build] of Object.entries(presetFiles)) {
  writeFileSync(new URL(`../../config/${file}`, import.meta.url), renderPreset(build()));
}

writeFileSync(new URL("../../widgets/src/palette.json", import.meta.url), renderWidgetPalettes());
