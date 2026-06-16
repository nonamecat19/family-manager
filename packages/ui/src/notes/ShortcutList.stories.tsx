import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { ShortcutList } from "./Desktop.tsx";

const meta = {
  title: "Notes/ShortcutList",
  component: ShortcutList,
  args: {
    visible: true,
    title: "Keyboard shortcuts",
    closeLabel: "Close",
    onClose: fn(),
    groups: [
      {
        title: "Anywhere",
        items: [
          { label: "Search and commands", keys: "Ctrl+K" },
          { label: "New note", keys: "Ctrl+N" },
          { label: "Quick capture from any app", keys: "Ctrl+Shift+Space" },
        ],
      },
      {
        title: "In a note",
        items: [
          { label: "Focus mode", keys: "Ctrl+." },
          { label: "Bold", keys: "Ctrl+B" },
        ],
      },
    ],
  },
} satisfies Meta<typeof ShortcutList>;

export default meta;

type Story = StoryObj<typeof meta>;

export const English: Story = {
  play: async ({ args }) => {
    const page = within(document.body);
    await waitFor(() => expect(page.getByLabelText("Focus mode, Ctrl+.")).toBeVisible());
    await userEvent.click(page.getAllByRole("button", { name: "Close" })[1]!);
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: {
    title: "Клавіатурні скорочення",
    closeLabel: "Закрити",
    groups: [
      {
        title: "Будь-де",
        items: [
          { label: "Пошук і команди", keys: "Ctrl+K" },
          { label: "Швидка нотатка з будь-якого застосунку", keys: "Ctrl+Shift+Space" },
        ],
      },
      { title: "У нотатці", items: [{ label: "Режим зосередження", keys: "Ctrl+." }] },
    ],
  },
  play: async () => {
    await waitFor(() => expect(within(document.body).getByLabelText("Режим зосередження, Ctrl+.")).toBeVisible());
  },
};
