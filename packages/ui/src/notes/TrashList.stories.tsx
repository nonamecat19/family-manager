import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { TrashList } from "./History.tsx";

const meta = {
  title: "Notes/TrashList",
  component: TrashList,
  args: {
    entries: [
      { id: "a", title: "Old shopping list", detail: "29 days left" },
      { id: "b", title: "Draft letter", detail: "1 day left" },
    ],
    restoreLabel: "Restore",
    purgeLabel: "Delete forever",
    emptyTitle: "Trash is empty",
    emptyBody: "Deleted notes stay here for 30 days.",
    onRestore: fn(),
    onPurge: fn(),
  },
} satisfies Meta<typeof TrashList>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Entries: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getAllByRole("button", { name: "Restore" })[0]!);
    await expect(args.onRestore).toHaveBeenCalledWith("a");
    await userEvent.click(canvas.getAllByRole("button", { name: "Delete forever" })[1]!);
    await expect(args.onPurge).toHaveBeenCalledWith("b");
  },
};

export const Empty: Story = { args: { entries: [] } };

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: {
    entries: [{ id: "a", title: "Старий список покупок", detail: "Залишилося 29 днів" }],
    restoreLabel: "Відновити",
    purgeLabel: "Видалити назавжди",
  },
};

export const EmptyUkrainian: Story = {
  globals: { locale: "uk" },
  args: { entries: [], emptyTitle: "Смітник порожній", emptyBody: "Видалені нотатки зберігаються тут 30 днів." },
};
