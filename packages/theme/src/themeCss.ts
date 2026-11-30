import { readFileSync } from "node:fs";

export function readThemeVariables(file: string): Record<string, string> {
  const css = readFileSync(new URL(`../../config/${file}`, import.meta.url), "utf8");
  return Object.fromEntries([...css.matchAll(/^\s*(--[\w-]+):\s*([^;]+);$/gm)].map(([, name, value]) => [name, (value ?? "").trim()]));
}
