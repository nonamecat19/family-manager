import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { Select, type SelectProps } from "./Select.tsx";

type Currency = "uah" | "eur" | "usd" | "pln";

const meta = {
  title: "Forms/Select",
  component: Select,
  args: {
    label: "Currency",
    value: null,
    placeholder: "Choose a currency",
    hint: "Used for new expenses.",
    error: null,
    disabled: false,
    testID: "currency",
    onChange: fn(),
    options: [
      { value: "uah", label: "Hryvnia" },
      { value: "eur", label: "Euro" },
      { value: "usd", label: "US dollar" },
      { value: "pln", label: "Złoty", disabled: true },
    ],
  },
} satisfies Meta<typeof Select<Currency>>;

export default meta;

type Story = StoryObj<typeof meta>;

function Controlled(props: SelectProps<string>) {
  const [value, setValue] = useState(props.value);
  return (
    <Select
      {...props}
      value={value}
      onChange={(next) => {
        setValue(next);
        props.onChange(next);
      }}
    />
  );
}

export const Placeholder: Story = {};

export const Chosen: Story = { args: { value: "eur" } };

export const Invalid: Story = { args: { error: "Choose a currency first" } };

export const Disabled: Story = { args: { value: "uah", disabled: true } };

export const PickWithKeyboard: Story = {
  render: (args) => <Controlled {...args} />,
  play: async ({ args, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const trigger = page.getByTestId("currency");
    await userEvent.tab();
    await expect(trigger).toHaveFocus();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await userEvent.keyboard("{Enter}");
    await expect(await page.findByRole("listbox", { name: "Currency" })).toBeInTheDocument();
    await waitFor(() => expect(page.getByRole("option", { name: "Hryvnia" })).toHaveFocus());
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{Enter}");
    await expect(args.onChange).toHaveBeenCalledWith("usd");
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(trigger).toHaveAccessibleName("Currency: US dollar");
  },
};

export const EscapeKeepsValue: Story = {
  args: { value: "uah" },
  render: (args) => <Controlled {...args} />,
  play: async ({ args, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const trigger = page.getByTestId("currency");
    await userEvent.click(trigger);
    await waitFor(() => expect(page.getByRole("option", { name: "Hryvnia" })).toHaveFocus());
    await expect(page.getByRole("option", { name: "Hryvnia" })).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("listbox")).toBeNull());
    await expect(args.onChange).not.toHaveBeenCalled();
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};
