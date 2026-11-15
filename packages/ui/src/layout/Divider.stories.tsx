import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, within } from "storybook/test";

import { Text } from "../text/Text.tsx";
import { Inline, Stack } from "./Box.tsx";
import { Divider } from "./Divider.tsx";

const words = {
  milk: "Milk",
  bread: "Bread",
  apples: "Apples",
  income: "Income",
  expense: "Expense",
};

const meta = { title: "Layout/Divider", component: Divider } satisfies Meta<typeof Divider>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Horizontal: Story = {
  render: (args) => (
    <Stack gap="md">
      <Text variant="title">{words.milk}</Text>
      <Divider {...args} />
      <Text variant="title">{words.bread}</Text>
      <Divider inset="lg" />
      <Text variant="title">{words.apples}</Text>
    </Stack>
  ),
};

export const Vertical: Story = {
  args: { vertical: true, inset: "xs" },
  render: (args) => (
    <Inline gap="md">
      <Text variant="title">{words.income}</Text>
      <Divider {...args} />
      <Text variant="title">{words.expense}</Text>
    </Inline>
  ),
};

export const HorizontalInCentredStack: Story = {
  render: () => (
    <Stack gap="md" align="center" testID="stack">
      <Text variant="title">{words.milk}</Text>
      <Divider />
      <Text variant="title">{words.bread}</Text>
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    const stack = within(canvasElement).getByTestId("stack");
    const line = stack.children[1] as HTMLElement;
    await expect(line.getBoundingClientRect().width).toBeCloseTo(stack.getBoundingClientRect().width, 0);
  },
};
