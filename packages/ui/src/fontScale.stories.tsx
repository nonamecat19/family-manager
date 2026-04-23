import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { Text } from "./text/Text.tsx";
import { expect, within } from "storybook/test";

import { FontScaleProvider, useFontScale } from "./fontScale.tsx";

function ScaleReadout() {
  return <Text testID="scale">{`font scale ${useFontScale()}`}</Text>;
}

const meta = {
  title: "Foundations/FontScaleProvider",
  component: FontScaleProvider,
  args: { scale: 2, children: <ScaleReadout /> },
} satisfies Meta<typeof FontScaleProvider>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Doubled: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId("scale")).toHaveTextContent("font scale 2");
  },
};
