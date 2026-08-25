import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { fontFaces } from "./roles.ts";

const root = new URL("../../../", import.meta.url);
const faces = [...new Set(Object.values(fontFaces))];
const ukrainian = "абвгґдеєжзиіїйклмнопрстуфхцчшщьюя";
const required = [...ukrainian, ...ukrainian.toUpperCase(), "’", "«", "»", "…", "—", "№", "₴"];

function fontFile(face: string): Buffer {
  const [family, weight] = face.split("_") as [string, string];
  const slug = family.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase();
  return readFileSync(new URL(`packages/ui/node_modules/@expo-google-fonts/${slug}/${weight}/${face}.ttf`, root));
}

function tableOffset(font: Buffer, tag: string): number {
  for (let index = 0; index < font.readUInt16BE(4); index++) {
    const record = 12 + index * 16;
    if (font.toString("latin1", record, record + 4) === tag) return font.readUInt32BE(record + 8);
  }
  throw new Error(`no ${tag} table`);
}

function codePoints(font: Buffer): Set<number> {
  const cmap = tableOffset(font, "cmap");
  const points = new Set<number>();
  for (let index = 0; index < font.readUInt16BE(cmap + 2); index++) {
    const table = cmap + font.readUInt32BE(cmap + 8 + index * 8);
    if (font.readUInt16BE(table) !== 4) continue;
    const segments = font.readUInt16BE(table + 6) / 2;
    for (let segment = 0; segment < segments; segment++) {
      const end = font.readUInt16BE(table + 14 + segment * 2);
      const start = font.readUInt16BE(table + 16 + segments * 2 + segment * 2);
      const delta = font.readUInt16BE(table + 16 + segments * 4 + segment * 2);
      const rangeAt = table + 16 + segments * 6 + segment * 2;
      const range = font.readUInt16BE(rangeAt);
      for (let point = start; point <= end && point !== 0xffff; point++) {
        let glyph = (point + delta) & 0xffff;
        if (range !== 0) {
          const raw = font.readUInt16BE(rangeAt + range + (point - start) * 2);
          glyph = raw === 0 ? 0 : (raw + delta) & 0xffff;
        }
        if (glyph !== 0) points.add(point);
      }
    }
  }
  return points;
}

for (const face of faces) {
  test(`${face} has every Ukrainian glyph`, () => {
    const points = codePoints(fontFile(face));
    assert.deepEqual(
      required.filter((char) => !points.has(char.codePointAt(0)!)),
      [],
    );
  });
}

test("the shared loader loads every font face", () => {
  const loader = readFileSync(new URL("packages/ui/src/fonts.ts", root), "utf8");
  assert.deepEqual(
    faces.filter((face) => !new RegExp(`^\\s+${face},$`, "m").test(loader)),
    [],
  );
});

test("every app uses the shared loader and no other", () => {
  for (const app of ["finance", "home", "notes", "recipes", "tasks"]) {
    const layout = readFileSync(new URL(`apps/${app}/app/_layout.tsx`, root), "utf8");
    assert.match(layout, /const fontsLoaded = useAppFonts\(\);/, app);
    assert.doesNotMatch(layout, /expo-font|@expo-google-fonts/, app);
  }
});
