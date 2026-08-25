#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

export const EACH_BYTES = 300 * 1024;
export const TOTAL_BYTES = 25 * 1024 * 1024;

export function audit(dir) {
  if (!fs.existsSync(dir)) return { count: 0, total: 0, problems: [`${dir} does not exist`] };
  const problems = [];
  let total = 0;
  const files = fs.readdirSync(dir).filter((name) => name.endsWith(".png"));
  for (const name of files) {
    const size = fs.statSync(path.join(dir, name)).size;
    total += size;
    if (size > EACH_BYTES) problems.push(`${name} is ${size} bytes, over ${EACH_BYTES}`);
  }
  if (total > TOTAL_BYTES) problems.push(`screenshots total ${total} bytes, over ${TOTAL_BYTES}`);
  return { count: files.length, total, problems };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === import.meta.filename) {
  const dir = path.resolve(process.argv[2] ?? "packages/ui/visual/__screenshots__");
  const { count, total, problems } = audit(dir);
  for (const problem of problems) console.error(problem);
  console.log(`${count} screenshot(s), ${total} bytes`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}
