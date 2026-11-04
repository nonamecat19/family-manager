import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { fn } from "storybook/test";

import { FileList } from "./Files.tsx";

const meta = {
  title: "Notes/FileList",
  component: FileList,
  args: {
    title: "Files",
    items: [
      { id: "1", name: "Lease agreement.pdf", detail: "1.2 MB", onOpen: fn() },
      { id: "2", name: "photo.jpg", detail: "Waiting for a connection", actions: [{ label: "Remove", onPress: fn(), tone: "danger" }] },
      {
        id: "3",
        name: "receipt.png",
        detail: "Not sent: you can no longer edit this note",
        failed: true,
        actions: [
          { label: "Try again", onPress: fn() },
          { label: "Remove", onPress: fn(), tone: "danger" },
        ],
      },
    ],
  },
} satisfies Meta<typeof FileList>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Mixed: Story = {};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: {
    title: "Файли",
    items: [
      { id: "1", name: "Договір оренди.pdf", detail: "1,2 МБ", onOpen: fn() },
      { id: "2", name: "photo.jpg", detail: "Чекає на з’єднання", actions: [{ label: "Прибрати", onPress: fn(), tone: "danger" }] },
      {
        id: "3",
        name: "receipt.png",
        detail: "Не надіслано: ви більше не можете редагувати цю нотатку",
        failed: true,
        actions: [
          { label: "Спробувати ще", onPress: fn() },
          { label: "Прибрати", onPress: fn(), tone: "danger" },
        ],
      },
    ],
  },
};
