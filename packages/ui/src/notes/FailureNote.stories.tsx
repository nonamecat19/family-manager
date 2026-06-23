import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { FailureNote } from "./Unsent.tsx";

const meta = {
  title: "Notes/FailureNote",
  component: FailureNote,
  args: { message: "The comment was not sent. Try again." },
} satisfies Meta<typeof FailureNote>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Failed: Story = {};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: { message: "Коментар не надіслано. Спробуйте ще раз." },
};
