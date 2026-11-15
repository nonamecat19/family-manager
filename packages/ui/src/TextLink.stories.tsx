import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { TextLink } from "./primitives.tsx";

const label = "Підключені облікові записи";

const meta = {
  title: "Components/TextLink",
  component: TextLink,
  args: { label, onPress: fn(), testID: "link" },
  tags: ["visual-only-light", "visual-only-phone"],
} satisfies Meta<typeof TextLink>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const link = within(canvasElement).getByRole("button", { name: label });
    await expect(link).toHaveAttribute("data-testid", "link");
    await userEvent.click(link);
    await expect(args.onPress).toHaveBeenCalledOnce();
  },
};
