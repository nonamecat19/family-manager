import { expect } from "storybook/test";

import { layoutProblems } from "./fit.ts";
import { pseudo } from "./pseudo.ts";

const TEXT_NAME =
  /^(label|title|body|hint|placeholder|message|subtitle|description|alt|caption|aria-label)$|[a-z](Label|Title|Body|Hint|Placeholder|Message|Text|Description|Subtitle)$/;

function plain(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}

function stretchNamed(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stretchNamed);
  if (!plain(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([name, inner]) => [name, stretchValue(name, inner)]));
}

function stretchText(value: unknown): unknown {
  if (typeof value === "string") return value.trim() === "" ? value : pseudo(value);
  if (Array.isArray(value)) return value.map(stretchText);
  return stretchNamed(value);
}

function stretchValue(name: string, value: unknown): unknown {
  return TEXT_NAME.test(name) ? stretchText(value) : stretchNamed(value);
}

export function pseudoArgs(args: Record<string, unknown>): Record<string, unknown> {
  return stretchNamed(args) as Record<string, unknown>;
}

export type PseudoExemptions = Record<string, string>;

export interface PseudoParameters {
  exempt?: PseudoExemptions;
  skip?: string;
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

export const PSEUDO_SKIPPED_TITLE = "Long text/";

export async function expectPseudoFits(canvasElement: HTMLElement, parameters: PseudoParameters = {}) {
  if (parameters.skip !== undefined) {
    await expect(parameters.skip.trim(), "a pseudo skip needs a reason").not.toBe("");
    await expect(parameters.exempt, "a skipped story needs no exemptions").toBeUndefined();
    return;
  }
  const exemptions = Object.entries(parameters.exempt ?? {});
  for (const [text, reason] of exemptions) await expect(reason.trim(), `pseudo exemption for "${text}" needs a reason`).not.toBe("");
  await document.fonts.ready;
  await nextFrame();
  await nextFrame();
  const used = new Set<string>();
  const problems = layoutProblems(canvasElement, "any", { ellipsis: true, scrolled: true, initials: true, wrapped: true }).filter((problem) => {
    const matched = exemptions.filter(([text]) => problem.text === text);
    for (const [text] of matched) used.add(text);
    return matched.length === 0;
  });
  await expect(problems.map((problem) => problem.message), "layout in the pseudo locale").toEqual([]);
  await expect(exemptions.map(([text]) => text).filter((text) => !used.has(text)), "pseudo exemptions that matched nothing").toEqual([]);
}
