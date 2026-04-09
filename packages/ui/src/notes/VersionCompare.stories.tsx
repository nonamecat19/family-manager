import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { VersionCompare } from "./History.tsx";

const meta = {
  title: "Notes/VersionCompare",
  component: VersionCompare,
  args: {
    lines: [
      { key: "1", text: "Milk", change: "same" },
      { key: "2", text: "Bread", change: "added", label: "Added later" },
      { key: "3", text: "Butter", change: "removed", label: "Not in the note now" },
      { key: "4", text: "Six eggs", change: "changed", label: "Changed later" },
    ],
  },
} satisfies Meta<typeof VersionCompare>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Changes: Story = {};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: {
    lines: [
      { key: "1", text: "Молоко", change: "same" },
      { key: "2", text: "Хліб", change: "added", label: "Додано пізніше" },
      { key: "3", text: "Масло", change: "removed", label: "Зараз цього в нотатці немає" },
      { key: "4", text: "Шість яєць", change: "changed", label: "Змінено пізніше" },
    ],
  },
};
