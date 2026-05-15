import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { PickerButton } from "./PickerButton.tsx";

const meta = {
  title: "Forms/PickerButton",
  component: PickerButton,
  args: {
    label: "Who",
    value: "Olena",
    onPress: fn(),
    avatar: { name: "Olena", index: 0 },
  },
} satisfies Meta<typeof PickerButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const WithAvatar: Story = {
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole("button", { name: "Who: Olena" });
    await expect(button).toHaveTextContent(/^Olena$/);
    await userEvent.click(button);
    await expect(args.onPress).toHaveBeenCalled();
  },
};

export const WithIcon: Story = {
  args: { label: "Account", value: "Mono", avatar: undefined, icon: "credit-card" },
};

export const LongUkrainian: Story = {
  args: { label: "Хто", value: "Олександра Шевченко-Коваленко", avatar: { name: "Олександра", index: 2 } },
};
