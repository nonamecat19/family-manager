import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, within } from "storybook/test";

import { Title } from "../text/deprecated.tsx";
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
      <Title>{words.milk}</Title>
      <Divider {...args} />
      <Title>{words.bread}</Title>
      <Divider inset="lg" />
      <Title>{words.apples}</Title>
    </Stack>
  ),
};

export const Vertical: Story = {
  args: { vertical: true, inset: "xs" },
  render: (args) => (
    <Inline gap="md">
      <Title>{words.income}</Title>
      <Divider {...args} />
      <Title>{words.expense}</Title>
    </Inline>
  ),
};

export const HorizontalInCentredStack: Story = {
  render: () => (
    <Stack gap="md" align="center" testID="stack">
      <Title>{words.milk}</Title>
      <Divider />
      <Title>{words.bread}</Title>
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    const stack = within(canvasElement).getByTestId("stack");
    const line = stack.children[1] as HTMLElement;
    await expect(line.getBoundingClientRect().width).toBeCloseTo(stack.getBoundingClientRect().width, 0);
  },
};
