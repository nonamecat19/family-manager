import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { Title } from "../text/deprecated.tsx";
import { Inline, Stack } from "./Box.tsx";
import { Divider } from "./Divider.tsx";

const meta = { title: "Layout/Divider", component: Divider } satisfies Meta<typeof Divider>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Horizontal: Story = {
  render: (args) => (
    <Stack gap="md">
      <Title>Milk</Title>
      <Divider {...args} />
      <Title>Bread</Title>
      <Divider inset="lg" />
      <Title>Apples</Title>
    </Stack>
  ),
};

export const Vertical: Story = {
  args: { vertical: true, inset: "xs" },
  render: (args) => (
    <Inline gap="md">
      <Title>Income</Title>
      <Divider {...args} />
      <Title>Expense</Title>
    </Inline>
  ),
};
