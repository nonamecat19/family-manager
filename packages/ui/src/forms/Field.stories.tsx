import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Field } from "./TextField.tsx";

const meta = {
  title: "Components/Field",
  component: Field,
  args: { label: "Name", placeholder: "Groceries", onChangeText: fn(), className: "" },
} satisfies Meta<typeof Field>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const Typed: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.type(within(canvasElement).getByRole("textbox", { name: "Name" }), "Milk");
    await expect(args.onChangeText).toHaveBeenLastCalledWith("Milk");
  },
};

export const Filled: Story = { args: { defaultValue: "Weekly shopping" } };

export const Invalid: Story = { args: { error: "Enter a name" } };

export const HintAndRequired: Story = { args: { hint: "Shown to everyone in the family", required: true } };

export const Multiline: Story = { args: { label: "Notes", multiline: true, placeholder: "Anything to remember" } };

export const LongUkrainian: Story = {
  args: {
    label: "Назва щомісячного бюджету на продукти та господарські товари",
    placeholder: "Наприклад, продукти",
    error: "Введіть назву, щоб інші учасники родини могли її знайти",
  },
};
