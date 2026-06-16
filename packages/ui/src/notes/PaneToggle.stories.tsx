import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { PaneToggle } from "./Desktop.tsx";

const meta = {
  title: "Notes/PaneToggle",
  component: PaneToggle,
  args: { icon: "chat-teardrop-text", label: "Comments", active: false, hint: "Shows the comments beside the note", onPress: fn(), testID: "pane-comments" },
} satisfies Meta<typeof PaneToggle>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Closed: Story = {
  play: async ({ args, canvasElement }) => {
    const toggle = within(canvasElement).getByRole("button", { name: "Comments" });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(toggle);
    await expect(args.onPress).toHaveBeenCalledOnce();
  },
};

export const Open: Story = {
  args: { active: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: "Comments" })).toHaveAttribute("aria-pressed", "true");
  },
};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: { icon: "arrows-out-line-vertical", label: "Режим зосередження", active: true },
};
