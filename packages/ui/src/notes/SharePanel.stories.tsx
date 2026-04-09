import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { SharePanel } from "./SharePanel.tsx";

const meta = {
  title: "Notes/SharePanel",
  component: SharePanel,
  args: {
    intro: "Notes are private until you share them. Sharing a notebook shares everything in it.",
    audience: "people",
    audienceLabels: { me: "Only me", family: "Everyone in the family", people: "Chosen people" },
    accessLabels: { view: "View", edit: "Edit" },
    removeLabel: "Stop sharing",
    familyAccess: "view",
    people: [
      { id: "olena", name: "Olena", access: "edit" },
      { id: "taras", name: "Taras" },
    ],
    inherited: [],
    inheritedTitle: "Also seen through the notebook “Home”",
    busy: false,
    onAudience: fn(),
    onFamilyAccess: fn(),
    onPersonAccess: fn(),
    onPersonRemove: fn(),
  },
} satisfies Meta<typeof SharePanel>;

export default meta;

type Story = StoryObj<typeof meta>;

export const People: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Stop sharing" }));
    await expect(args.onPersonRemove).toHaveBeenCalledWith("olena");
    await userEvent.click(canvas.getAllByText("View")[1]!);
    await expect(args.onPersonAccess).toHaveBeenCalledWith("taras", "view");
    await userEvent.click(canvas.getByText("Only me"));
    await expect(args.onAudience).toHaveBeenCalledWith("me");
  },
};

export const Family: Story = {
  args: { audience: "family" },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByText("Edit"));
    await expect(args.onFamilyAccess).toHaveBeenCalledWith("edit");
  },
};

export const Inherited: Story = {
  args: { audience: "me", inherited: [{ id: "olena", text: "Olena: can edit" }] },
};

export const Busy: Story = {
  args: { busy: true },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByText("Only me"));
    await expect(args.onAudience).not.toHaveBeenCalled();
  },
};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: {
    intro: "Нотатки бачите лише ви, доки не поділитеся. Доступ до блокнота відкриває все, що в ньому.",
    audienceLabels: { me: "Лише я", family: "Уся родина", people: "Обрані люди" },
    accessLabels: { view: "Перегляд", edit: "Редагування" },
    removeLabel: "Закрити доступ",
    people: [
      { id: "olena", name: "Олена", access: "edit" },
      { id: "taras", name: "Тарас" },
    ],
    inheritedTitle: "Також видно через блокнот «Дім»",
    inherited: [{ id: "olena", text: "Олена: редагування" }],
  },
};
