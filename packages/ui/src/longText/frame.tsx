import type { ReactNode } from "react";
import { View } from "react-native";
import { expect } from "storybook/test";

import { layoutProblems, type WordBreaks } from "./fit.ts";
import { longTextFor, type LongTextKey, type LongTextLocale } from "./strings.ts";

export const NARROW_PHONE = 320;
export const SCREEN_MARGIN = 16;
export const FRAME_TEST_ID = "long-text-frame";

export function LongTextFrame({ narrow, children }: { narrow: boolean; children: ReactNode }) {
  return (
    <View testID={FRAME_TEST_ID} style={{ width: narrow ? NARROW_PHONE - 2 * SCREEN_MARGIN : "100%", gap: 20 }}>
      {children}
    </View>
  );
}

export const CONTRAST_FINDINGS = {
  segTabs: "SegTabs draws unselected labels in neutral[600] on neutral[200], 3.49:1 in light. Reported to the design lane (0011 d14).",
  statTile: "StatTile draws its label in neutral[600] on neutral[100], 3.92:1 in light. Reported to the design lane (0011 d18).",
  gateReference: "GateMessage draws the error reference in neutral[600] on the page, 3.6:1 in light. Reported to the design lane (0011 d18).",
  headerKicker: "ScreenHeader draws its kicker in neutral[600] on the page, 3.6:1 in light. Reported to the design lane (0011).",
  settingsMuted:
    "SettingsSection titles and hints and SettingsLinkRow meta use neutral[600], 3.6:1 on the page and 3.92:1 on neutral[100] in light. Reported to the design lane (0011).",
} as const;

export type ContrastFinding = keyof typeof CONTRAST_FINDINGS;

export function KnownLowContrast({ finding, children }: { finding: ContrastFinding; children: ReactNode }) {
  return <View testID={`contrast-finding-${finding}`}>{children}</View>;
}

export const skipKnownLowContrast = {
  a11y: { context: { exclude: ['[data-testid^="contrast-finding-"]'] } },
};

export function withoutContrastCheck(finding: ContrastFinding) {
  return { a11y: { config: { rules: [{ id: "color-contrast", enabled: false }] } }, contrastFinding: CONTRAST_FINDINGS[finding] };
}

export function textsFor(globals: Record<string, unknown>): Record<LongTextKey, string> {
  const locale: LongTextLocale = globals.locale === "uk" ? "uk" : globals.locale === "pseudo" ? "pseudo" : "en";
  return longTextFor(locale);
}

export type Exemptions = Partial<Record<LongTextKey, string>>;

export async function expectTextFits(
  canvasElement: HTMLElement,
  texts: Record<LongTextKey, string>,
  exemptions: Exemptions = {},
  wordBreaks: WordBreaks = "any",
) {
  const exempt = new Map<LongTextKey, string>();
  for (const [key, reason] of Object.entries(exemptions) as [LongTextKey, string][]) {
    await expect(reason.trim(), `exemption for ${key} needs a reason`).not.toBe("");
    exempt.set(key, texts[key]);
  }
  await document.fonts.ready;
  const frame = canvasElement.querySelector(`[data-testid="${FRAME_TEST_ID}"]`);
  await expect(frame).not.toBeNull();
  const used = new Set<LongTextKey>();
  const problems = layoutProblems(frame as Element, wordBreaks).filter((problem) => {
    const shown = problem.text.replace(/…$/, "");
    const matched = [...exempt].filter(([, text]) => text.startsWith(shown)).map(([key]) => key);
    for (const key of matched) used.add(key);
    return matched.length === 0;
  });
  await expect(problems.map((problem) => problem.message), wordBreaks === "amounts" ? LARGE_TEXT_WORD_BREAKS : undefined).toEqual([]);
  await expect([...exempt.keys()].filter((key) => !used.has(key)), "exemptions that matched nothing").toEqual([]);
}

export const LARGE_TEXT_WORD_BREAKS =
  "At 200% text a word longer than the line may wrap inside the word, which keeps it readable (WCAG 1.4.10 reflow); an amount must still never break.";

export function wordBreaksFor(globals: Record<string, unknown>): WordBreaks {
  return globals.textSize === "2" ? "amounts" : "any";
}

export function fits(exemptions: Exemptions = {}) {
  return async ({ canvasElement, globals }: { canvasElement: HTMLElement; globals: Record<string, unknown> }) => {
    if (globals.textSize === "2") await expect(document.body.style.getPropertyValue("zoom")).toBe("2");
    await expectTextFits(canvasElement, textsFor(globals), exemptions, wordBreaksFor(globals));
  };
}

const narrow = { value: "narrow", isRotated: false };
const phone = { value: "phone", isRotated: false };

export const narrowUkrainian = { globals: { locale: "uk", textSize: "1", viewport: narrow }, args: { narrow: true } };
export const narrowPseudo = { globals: { locale: "pseudo", textSize: "1", viewport: narrow }, args: { narrow: true } };
export const largeUkrainian = { globals: { locale: "uk", textSize: "2", viewport: phone }, args: { narrow: false } };
export const largeEnglish = { globals: { locale: "en", textSize: "2", viewport: phone }, args: { narrow: false } };
