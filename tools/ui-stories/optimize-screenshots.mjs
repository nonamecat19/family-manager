#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { decode, encode, samePixels } from "./png.mjs";

export function optimize(file) {
  const recorded = fs.readFileSync(file);
  const image = decode(recorded);
  const encoded = encode(image);
  if (encoded.length >= recorded.length) return { before: recorded.length, after: recorded.length };
  if (!samePixels(image, decode(encoded))) throw new Error(`${file} changed pixels when re-encoded`);
  fs.writeFileSync(file, encoded);
  return { before: recorded.length, after: encoded.length };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === import.meta.filename) {
  const dir = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, "../../packages/ui/visual/__screenshots__"));
  let before = 0;
  let after = 0;
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith(".png")).sort()) {
    const result = optimize(path.join(dir, name));
    before += result.before;
    after += result.after;
  }
  console.log(`screenshots ${before} -> ${after} bytes`);
}
