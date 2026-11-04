import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { PhotoBlock } from "./Files.tsx";

const meta = {
  title: "Notes/PhotoBlock",
  component: PhotoBlock,
  args: { uri: null, label: "Photo", status: "Loading the photo" },
} satisfies Meta<typeof PhotoBlock>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Loading: Story = {};

export const Unavailable: Story = {
  args: { status: "The photo cannot be shown right now" },
};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: { label: "Фото", status: "Фото завантажується" },
};
