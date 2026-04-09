import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { VersionList } from "./History.tsx";

const meta = {
  title: "Notes/VersionList",
  component: VersionList,
  args: {
    entries: [
      { id: "3", title: "Today, 14:20", detail: "Olena" },
      { id: "2", title: "Yesterday, 09:05", detail: "Taras" },
    ],
    selectedId: "3",
    onSelect: fn(),
  },
} satisfies Meta<typeof VersionList>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Selected: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: /Yesterday, 09:05.*Taras/ }));
    await expect(args.onSelect).toHaveBeenCalledWith("2");
  },
};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: {
    entries: [
      { id: "3", title: "Сьогодні, 14:20", detail: "Олена" },
      { id: "2", title: "Учора, 09:05", detail: "Тарас" },
    ],
  },
};
