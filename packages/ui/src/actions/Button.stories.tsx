import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Button } from "./primitives.tsx";

const meta = {
  title: "Components/Button",
  component: Button,
  args: { title: "Save", onPress: fn(), testID: "save" },
  argTypes: { tone: { control: "inline-radio", options: ["primary", "danger", "quiet"] } },
} satisfies Meta<typeof Button>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Primary: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Save" }));
    await expect(args.onPress).toHaveBeenCalledOnce();
  },
};

export const Danger: Story = { args: { title: "Delete", tone: "danger" } };

export const Quiet: Story = { args: { title: "Cancel", tone: "quiet" } };

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
  },
};

export const Busy: Story = { args: { busy: true } };

export const LongUkrainian: Story = {
  args: { title: "Зберегти зміни та повідомити всіх учасників родини" },
};
