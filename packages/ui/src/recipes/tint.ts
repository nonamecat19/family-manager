import type { Theme } from "@fm/theme";

import type { Tint } from "../tokens.ts";

const NAMED: Record<string, number> = {
  breakfast: 0,
  lunch: 1,
  dinner: 2,
  dessert: 3,
};

function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

export function recipeTint(t: Theme, key: string | undefined, index = 0): Tint {
  const tints: readonly Tint[] = [
    { bg: t.accent2[200], fg: t.accent2[800] },
    { bg: t.accent[200], fg: t.accent[800] },
    { bg: t.accent2[300], fg: t.accent2[900] },
    { bg: t.accent[300], fg: t.accent[900] },
  ];
  const name = (key ?? "").trim().toLowerCase();
  const named = NAMED[name];
  if (named !== undefined) return tints[named]!;
  return tints[(name === "" ? index : hashString(name)) % tints.length]!;
}
