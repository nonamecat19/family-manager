import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { UnsentList } from "./Unsent.tsx";

const save = fn();
const discard = fn();

const meta = {
  title: "Notes/UnsentList",
  component: UnsentList,
  args: {
    title: "Not sent",
    body: "These changes cannot be sent. The text stays on this device until you discard it.",
    items: [
      {
        id: "a",
        title: "Trip plan",
        text: "Book the train\nAsk Olena about the keys",
        reason: "You no longer have access to this note.",
        actions: [
          { label: "Save as a new note", onPress: save },
          { label: "Discard", tone: "danger", onPress: discard },
        ],
      },
    ],
  },
} satisfies Meta<typeof UnsentList>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Refused: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Save as a new note" }));
    await expect(save).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Discard" }));
    await expect(discard).toHaveBeenCalled();
  },
};

export const WithoutText: Story = {
  args: {
    items: [
      {
        id: "b",
        title: "Unreadable saved edit",
        text: "",
        reason: "This saved edit cannot be read by this version of the app.",
        actions: [{ label: "Discard", tone: "danger", onPress: discard }],
      },
    ],
  },
};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: {
    title: "Не надіслано",
    body: "Ці зміни не вдається надіслати. Текст лишається на пристрої, доки ви його не відкинете.",
    items: [
      {
        id: "c",
        title: "Набраний текст",
        text: "Купити квитки на потяг",
        reason: "Написано для іншої родини, тому не буде надіслано.",
        actions: [{ label: "Відкинути", tone: "danger", onPress: discard }],
      },
    ],
  },
};
