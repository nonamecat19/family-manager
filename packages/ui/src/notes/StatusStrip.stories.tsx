import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { StatusStrip } from "./Unsent.tsx";

const meta = {
  title: "Notes/StatusStrip",
  component: StatusStrip,
  args: { label: "Sending 2 changes", tone: "busy", onPress: fn() },
} satisfies Meta<typeof StatusStrip>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Busy: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Sending 2 changes" }));
    await expect(args.onPress).toHaveBeenCalledOnce();
  },
};

export const Offline: Story = { args: { tone: "offline", label: "Offline — 1 change waits to send" } };

export const Failed: Story = { args: { tone: "failed", label: "2 changes were not sent — tap to review" } };

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: { tone: "failed", label: "2 зміни не надіслано — торкніться, щоб переглянути" },
};
