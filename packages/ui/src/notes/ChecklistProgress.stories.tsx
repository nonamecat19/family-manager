import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, within } from "storybook/test";

import { ChecklistProgress } from "./NoteSummary.tsx";

const meta = {
  title: "Notes/ChecklistProgress",
  component: ChecklistProgress,
  args: { done: 3, total: 7, label: "3 of 7" },
} satisfies Meta<typeof ChecklistProgress>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Partial: Story = {
  play: async ({ canvasElement }) => {
    const bar = within(canvasElement).getByRole("progressbar", { name: "3 of 7" });
    await expect(bar).toHaveAttribute("aria-valuenow", "3");
    await expect(bar).toHaveAttribute("aria-valuemax", "7");
  },
};

export const Complete: Story = { args: { done: 7, label: "7 of 7" } };

export const Ukrainian: Story = { globals: { locale: "uk" }, args: { label: "3 із 7" } };
