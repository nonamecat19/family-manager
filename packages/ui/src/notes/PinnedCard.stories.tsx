import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { PinnedCard } from "./NoteSummary.tsx";

const meta = {
  title: "Notes/PinnedCard",
  component: PinnedCard,
  args: {
    title: "Holiday plans",
    preview: "Trains, tickets and who feeds the cat",
    access: "shared",
    accessLabel: "Shared with others",
    onPress: fn(),
  },
} satisfies Meta<typeof PinnedCard>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Preview: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: /Holiday plans.*Trains/ }));
    await expect(args.onPress).toHaveBeenCalledOnce();
  },
};

export const Checklist: Story = {
  args: { title: "Packing list", preview: undefined, progress: { done: 4, total: 9, label: "4 of 9" } },
};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: {
    title: "Що взяти з собою в гори",
    preview: "Намет, спальники, аптечка, ліхтарики та теплий одяг",
    progress: { done: 4, total: 9, label: "4 із 9" },
  },
};
