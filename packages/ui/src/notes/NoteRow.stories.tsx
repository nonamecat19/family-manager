import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { NoteRow } from "./NoteSummary.tsx";

const meta = {
  title: "Notes/NoteRow",
  component: NoteRow,
  args: {
    title: "Weekly shopping",
    preview: "Milk, bread, apples and something for Saturday",
    meta: "Edited today",
    access: "private",
    accessLabel: "Only me",
    onPress: fn(),
    testID: "note-row",
  },
} satisfies Meta<typeof NoteRow>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Private: Story = {
  play: async ({ args, canvasElement }) => {
    const row = within(canvasElement).getByRole("button", { name: /Weekly shopping.*Only me.*Milk.*Edited today/ });
    await expect(row).toHaveStyle({ paddingTop: "12px" });
    await userEvent.click(row);
    await expect(args.onPress).toHaveBeenCalledOnce();
  },
};

export const SharedChecklist: Story = {
  args: { access: "shared", accessLabel: "Everyone in the family", progress: { done: 2, total: 5, label: "2 of 5" } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: /Weekly shopping.*2 of 5.*Edited today/ })).toBeVisible();
  },
};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: {
    title: "Список покупок на вихідні та святкову вечерю для всієї родини",
    preview: "Молоко, хліб, яблука, сир, зелень, борошно, а ще щось солодке до чаю, якщо прийдуть гості",
    meta: "Змінено сьогодні",
    access: "shared",
    accessLabel: "Уся родина",
    progress: { done: 2, total: 5, label: "2 із 5" },
  },
};
