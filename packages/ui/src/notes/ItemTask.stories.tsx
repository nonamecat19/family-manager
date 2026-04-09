import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { ItemTask } from "./ItemTask.tsx";

const meta = {
  title: "Notes/ItemTask",
  component: ItemTask,
  args: { label: "Make it a task", onPress: fn() },
} satisfies Meta<typeof ItemTask>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Create: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Make it a task" }));
    await expect(args.onPress).toHaveBeenCalledOnce();
  },
};

export const Disabled: Story = { args: { disabled: true } };

export const Linked: Story = { args: { label: "Olena, due tomorrow", onPress: undefined } };

export const Ukrainian: Story = { globals: { locale: "uk" }, args: { label: "Зробити завданням" } };
