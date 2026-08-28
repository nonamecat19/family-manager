import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { Text } from "react-native";
import { expect } from "storybook/test";

import { useTheme } from "../theme.tsx";
import { fits, LongTextFrame, narrowPseudo } from "./frame.tsx";
import { pseudo, PSEUDO_GROWTH } from "./pseudo.ts";
import { longText } from "./strings.ts";

const pairs = Object.values(longText);
const letters = (text: string) => text.replace(/\{\w+\}/g, "").match(/\p{L}/gu)?.length ?? 0;

function Lines() {
  const t = useTheme();
  return pairs.map((pair) => (
    <Text key={pair.en} style={{ color: t.text, fontSize: 13, fontFamily: t.fonts?.body }}>
      {pseudo(pair.en)}
    </Text>
  ));
}

const meta = {
  title: "Long text/Pseudo locale",
  args: { narrow: true },
  render: ({ narrow }) => (
    <LongTextFrame narrow={narrow}>
      <Lines />
    </LongTextFrame>
  ),
} satisfies Meta<{ narrow: boolean }>;

export default meta;

type Story = StoryObj<typeof meta>;

export const AtLeastFortyPercentLonger: Story = {
  ...narrowPseudo,
  play: async (context) => {
    for (const { en } of pairs) {
      const grown = pseudo(en);
      await expect(letters(grown), grown).toBeGreaterThanOrEqual(Math.ceil(letters(en) * (1 + PSEUDO_GROWTH)));
      await expect(grown.match(/\{\w+\}/g) ?? [], grown).toEqual(en.match(/\{\w+\}/g) ?? []);
    }
    await expect(pseudo("Reference {ref}")).toBe("[Rééférréññçéé {ref}]");
    const growth = pairs.reduce((sum, pair) => sum + pair.uk.length / pair.en.length, 0) / pairs.length;
    await expect(growth).toBeGreaterThanOrEqual(1 + PSEUDO_GROWTH);
    await fits()(context);
  },
};
