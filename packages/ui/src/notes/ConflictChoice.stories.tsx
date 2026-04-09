import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { ConflictChoice } from "./ConflictChoice.tsx";

const meta = {
  title: "Notes/ConflictChoice",
  component: ConflictChoice,
  args: {
    message: "Someone else changed this line while you were editing.",
    keepLabel: "Keep mine",
    discardLabel: "Use theirs",
    bothLabel: "Keep both",
    onKeep: fn(),
    onDiscard: fn(),
    onKeepBoth: fn(),
  },
} satisfies Meta<typeof ConflictChoice>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Choices: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Keep mine" }));
    await expect(args.onKeep).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Use theirs" }));
    await expect(args.onDiscard).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Keep both" }));
    await expect(args.onKeepBoth).toHaveBeenCalledOnce();
  },
};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: {
    message: "Хтось інший змінив цей рядок, поки ви його редагували.",
    keepLabel: "Залишити моє",
    discardLabel: "Взяти інший варіант",
    bothLabel: "Залишити обидва",
  },
};
