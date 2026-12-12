import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { View } from "react-native";
import { expect, waitFor, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { Progress } from "./Progress.tsx";
import { Stat, StatGroup, StatTile } from "./Stat.tsx";

const words = {
  saved: "saved this month",
  planned: "meals planned",
  amount: "₴12,480.50",
  big: "₴1,204,880.50",
  ofFive: "2 of 5",
  templates: "templates",
  budget: "Food budget",
  spent: "₴3,200 of ₴4,000",
  over: "Transport",
  overText: "₴1,150 of ₴1,000",
};

const meta = {
  title: "Data/Stat",
  component: Stat,
  subcomponents: { StatTile, StatGroup, Progress },
  args: { value: words.amount, label: words.saved, tone: "accent", testID: "stat" },
  argTypes: { tone: { control: "inline-radio", options: ["accent", "default", "income", "expense"] } },
} satisfies Meta<typeof Stat>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Single: Story = {
  decorators: [
    (Story) => (
      <View style={{ flexDirection: "row" }}>
        <Story />
      </View>
    ),
  ],
};

export const Group: Story = {
  render: (args) => (
    <StatGroup testID="group">
      <Stat {...args} />
      <Stat value={words.ofFive} label={words.planned} tone="default" />
      <StatTile value="12" label={words.templates} tone="accent" testID="tile" />
    </StatGroup>
  ),
};

export const GroupOnNarrowPhone: Story = {
  render: (args) => (
    <View style={{ width: 160 }}>
      <StatGroup testID="group">
        <Stat {...args} />
        <Stat value={words.ofFive} label={words.planned} tone="default" />
      </StatGroup>
    </View>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const first = canvas.getByTestId("stat").getBoundingClientRect();
    const second = canvas.getByText(words.ofFive).getBoundingClientRect();
    await expect(second.top).toBeGreaterThan(first.bottom - 1);
  },
};

export const LongAmountFits: Story = {
  args: { value: words.big },
  render: (args) => (
    <View style={{ width: 300, flexDirection: "row", gap: 10 }}>
      <Stat {...args} />
      <Stat value={words.big} label={words.planned} tone="expense" />
    </View>
  ),
  play: async ({ canvasElement }) => {
    const value = within(canvasElement).getByText(words.big, { selector: '[data-testid="stat"] *' });
    await waitFor(() => expect(Number.parseFloat(getComputedStyle(value).fontSize)).toBeLessThan(24));
    await expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth + 1);
    const size = Number.parseFloat(getComputedStyle(value).fontSize);
    await expect(value.getBoundingClientRect().height).toBeLessThan(size * 2);
  },
};

export const Progressing: Story = {
  render: () => (
    <Stack gap="lg">
      <Progress label={words.budget} value={3200} max={4000} valueText={words.spent} testID="budget" />
      <Progress label={words.over} value={1150} max={1000} valueText={words.overText} tone="danger" />
      <Progress label={words.planned} value={2} max={5} tone="income" />
      <Progress label={words.saved} value={0.4} tone="expense" />
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    const bar = within(canvasElement).getByRole("progressbar", { name: words.budget });
    await expect(bar).toHaveAttribute("aria-valuenow", "3200");
    await expect(bar).toHaveAttribute("aria-valuemax", "4000");
  },
};
