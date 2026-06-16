import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { NotesPlaceholder } from "./NotesHome.tsx";

const meta = {
  title: "Notes/NotesPlaceholder",
  component: NotesPlaceholder,
  args: {
    title: "Pick a note",
    body: "Choose something on the left, or start a new note.",
    action: { label: "New note", onPress: fn() },
  },
} satisfies Meta<typeof NotesPlaceholder>;

export default meta;

type Story = StoryObj<typeof meta>;

export const PickANote: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "New note" }));
    await expect(args.action?.onPress).toHaveBeenCalledOnce();
  },
};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: {
    title: "Оберіть нотатку",
    body: "Виберіть щось ліворуч або почніть нову нотатку.",
    action: { label: "Нова нотатка", onPress: fn() },
  },
};
