import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { Money } from "./Money.tsx";

const meta = {
  title: "Text/Money",
  component: Money,
  args: { amount: "1 240,50 ₴", testID: "money" },
} satisfies Meta<typeof Money>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Kinds: Story = {
  render: (args) => (
    <Stack gap="sm" align="end">
      <Money {...args} />
      <Money amount="+42 000,00 ₴" kind="income" />
      <Money amount="−1 111,11 ₴" kind="expense" />
      <Money amount="8 888,88 ₴" kind="transfer" />
    </Stack>
  ),
};

export const Large: Story = { args: { size: "lg", kind: "expense", amount: "−12 480,00 ₴" } };

export const TabularFigures: Story = {
  render: () => (
    <Stack gap="sm" align="end">
      <Money testID="ones" amount="1 111,11" size="sm" />
      <Money testID="eights" amount="8 888,88" size="sm" />
      <Money testID="large-ones" amount="1 111,11" size="lg" />
      <Money testID="large-eights" amount="8 888,88" size="lg" />
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    const width = (id: string) => within(canvasElement).getByTestId(id).getBoundingClientRect().width;
    await expect(Math.abs(width("ones") - width("eights"))).toBeLessThan(0.5);
    await expect(Math.abs(width("large-ones") - width("large-eights"))).toBeLessThan(0.5);
  },
};

export const DoubleSize: Story = { globals: { textSize: "2" }, args: { size: "lg", kind: "income", amount: "+1 242 000,00 ₴" } };

export const Spoken: Story = {
  args: { amount: "−50,00 ₴", kind: "expense", accessibilityLabel: "Витрата 50 гривень" },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("img", { name: "Витрата 50 гривень" })).toBeVisible();
  },
};
