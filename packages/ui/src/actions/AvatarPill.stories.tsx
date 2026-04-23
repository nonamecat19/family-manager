import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { AvatarPill } from "./AvatarPill.tsx";

const meta = {
  title: "Components/AvatarPill",
  component: AvatarPill,
  args: {
    label: "Olena",
    selected: false,
    onPress: fn(),
    avatar: { name: "Olena", index: 0 },
    testID: "pill",
  },
} satisfies Meta<typeof AvatarPill>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const pill = canvas.getByRole("button", { name: "Olena" });
    await expect(pill).toHaveTextContent(/^Olena$/);
    await expect(pill).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(pill);
    await expect(args.onPress).toHaveBeenCalled();
  },
};

export const Selected: Story = {
  args: { selected: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: "Olena" })).toHaveAttribute("aria-pressed", "true");
  },
};

export const WithoutAvatar: Story = {
  args: { label: "Усі", avatar: undefined },
};

export const LongUkrainian: Story = {
  args: { label: "Олександра Шевченко-Коваленко", avatar: { name: "Олександра", index: 2 } },
};
