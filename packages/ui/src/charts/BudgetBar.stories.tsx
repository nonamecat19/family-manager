import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { View } from "react-native";
import { expect, userEvent, within } from "storybook/test";

import { BudgetBar } from "./BudgetBar.tsx";

const words = {
  food: "Food",
  transport: "Transport",
  gifts: "Gifts",
  transportSpent: "₴1,150 of ₴1,000",
  giftsSpent: "₴0 of ₴2,000",
};

const meta = {
  title: "Charts/BudgetBar",
  component: BudgetBar,
  args: { label: words.food, spent: 3200, limit: 4000, valueText: "₴3,200 of ₴4,000", height: 6, testID: "budget" },
} satisfies Meta<typeof BudgetBar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const UnderTheLimit: Story = {
  play: async ({ canvasElement }) => {
    const bar = within(canvasElement).getByRole("progressbar", { name: words.food });
    await expect(bar).toHaveAttribute("aria-valuenow", "80");
    await expect(bar).toHaveAttribute("aria-valuetext", "₴3,200 of ₴4,000, 80%");
  },
};

export const OverTheLimit: Story = {
  args: { label: words.transport, spent: 1150, limit: 1000, valueText: "₴1,150 of ₴1,000" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Over budget")).toBeVisible();
    const bar = canvas.getByRole("progressbar", { name: words.transport });
    await expect(bar).toHaveAttribute("aria-valuenow", "100");
    await expect(bar).toHaveAttribute("aria-valuetext", "₴1,150 of ₴1,000, 115%, Over budget");
  },
};

export const PressedShowsTheTooltip: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId("budget-bar").nextElementSibling as Element);
    const tooltip = await canvas.findByRole("tooltip");
    await expect(tooltip).toHaveTextContent("Food");
    await expect(tooltip).toHaveTextContent("₴3,200 of ₴4,000 · 80%");
  },
};

export const WithoutALimit: Story = {
  args: { label: words.gifts, spent: 600, limit: 0, valueText: "₴600" },
};

export const Stacked: Story = {
  render: (args) => (
    <View style={{ gap: 18 }}>
      <BudgetBar {...args} />
      <BudgetBar label={words.transport} spent={1150} limit={1000} valueText={words.transportSpent} height={8} />
      <BudgetBar label={words.gifts} spent={0} limit={2000} valueText={words.giftsSpent} />
    </View>
  ),
};
