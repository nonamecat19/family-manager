import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { fn } from "storybook/test";

import { NoteFilesPanel } from "./Files.tsx";

const meta = {
  title: "Notes/NoteFilesPanel",
  component: NoteFilesPanel,
  args: {
    title: "Files",
    sources: [
      { key: "camera", icon: "camera", label: "Take a photo", onPress: fn() },
      { key: "photos", icon: "image", label: "Add photos", onPress: fn() },
      { key: "files", icon: "file-text", label: "Add a file", onPress: fn() },
    ],
    problem: "This file is larger than 10 MB and was not added.",
    items: [
      { id: "1", name: "Lease agreement.pdf", detail: "1.2 MB", onOpen: fn() },
      { id: "2", name: "photo.jpg", detail: "Waits to be sent", actions: [{ label: "Remove", onPress: fn(), tone: "danger" }] },
    ],
  },
} satisfies Meta<typeof NoteFilesPanel>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Editing: Story = {};

export const ReadOnly: Story = {
  args: { sources: [], problem: "" },
};

export const CameraBlocked: Story = {
  args: {
    problem: "The camera is blocked for this app. Turn it on in Settings to take a photo.",
    problemAction: { label: "Open settings", onPress: fn() },
    items: [],
  },
};

export const CameraBlockedUkrainian: Story = {
  globals: { locale: "uk" },
  args: {
    title: "Файли",
    problem: "Камеру для цього застосунку заблоковано. Увімкніть її в Налаштуваннях, щоб зробити фото.",
    problemAction: { label: "Відкрити налаштування", onPress: fn() },
    items: [],
  },
};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: {
    title: "Файли",
    sources: [
      { key: "photos", icon: "image", label: "Додати фото", onPress: fn() },
      { key: "files", icon: "file-text", label: "Додати файл", onPress: fn() },
    ],
    problem: "Такий файл додати не можна.",
    items: [{ id: "1", name: "Договір оренди.pdf", detail: "1.2 MB", onOpen: fn() }],
  },
};
