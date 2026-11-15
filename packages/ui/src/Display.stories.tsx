import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, within } from "storybook/test";

import { Stack } from "./layout/Box.tsx";
import { Display } from "./primitives.tsx";

const words = { week: "Вечері на цей тиждень", today: "Сьогодні", plan: "План" } as const;

const meta = {
  title: "Text/Display",
  component: Display,
  args: { children: words.week, size: 28 },
  tags: ["visual-only-light", "visual-only-phone"],
} satisfies Meta<typeof Display>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Sizes: Story = {
  render: (args) => (
    <Stack gap="md">
      <Display size={args.size}>{args.children}</Display>
      <Display size={22}>{words.today}</Display>
      <Display size={36}>{words.plan}</Display>
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(getComputedStyle(canvas.getByText(words.week)).fontSize).toBe("28px");
    await expect(getComputedStyle(canvas.getByText(words.plan)).fontSize).toBe("36px");
  },
};
