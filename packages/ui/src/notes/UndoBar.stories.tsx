import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { UndoBar } from "./History.tsx";

const meta = {
  title: "Notes/UndoBar",
  component: UndoBar,
  args: { message: "The note is in the trash.", actionLabel: "Undo", onAction: fn() },
} satisfies Meta<typeof UndoBar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Trashed: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Undo" }));
    await expect(args.onAction).toHaveBeenCalledOnce();
  },
};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: { message: "Нотатка у смітнику.", actionLabel: "Скасувати" },
};
