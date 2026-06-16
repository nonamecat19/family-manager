import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { TimeField } from "./TimeField";
import type { TimeFieldProps } from "./types.ts";

const words = { time: "Due time", late: "Pick a time before the day ends", hint: "Optional", chas: "Час" } as const;

const meta = {
  title: "Pickers/TimeField",
  component: TimeField,
  args: {
    label: words.time,
    value: "",
    onChange: fn(),
    locale: "en",
    hint: undefined,
    error: undefined,
    required: false,
    disabled: false,
    testID: "time",
  },
} satisfies Meta<typeof TimeField>;

export default meta;

type Story = StoryObj<typeof meta>;

function Controlled(props: TimeFieldProps) {
  const [value, setValue] = useState(props.value);
  return (
    <TimeField
      {...props}
      value={value}
      onChange={(next) => {
        props.onChange(next);
        setValue(next);
      }}
    />
  );
}

export const Empty: Story = {
  args: { hint: words.hint },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("group", { name: words.time })).toBeInTheDocument();
    const hours = canvas.getByRole("spinbutton", { name: `${words.time}, Hours` });
    await expect(hours).toHaveAccessibleDescription(words.hint);
    await expect(hours).toHaveAttribute("aria-valuetext", "Not set");
    await expect(hours).not.toHaveAttribute("aria-valuenow");
    await expect(canvas.queryByRole("button", { name: `Clear ${words.time}` })).toBeNull();
  },
};

export const Filled: Story = {
  args: { value: "14:05" },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const minutes = canvas.getByRole("spinbutton", { name: `${words.time}, Minutes` });
    await expect(minutes).toHaveAttribute("aria-valuenow", "5");
    await expect(minutes).toHaveAttribute("aria-valuetext", "14:05");
    await userEvent.click(canvas.getByRole("button", { name: `Clear ${words.time}` }));
    await expect(args.onChange).toHaveBeenCalledWith("");
  },
};

export const StoredSeconds: Story = {
  args: { value: "09:30:00" },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("spinbutton", { name: `${words.time}, Hours` })).toHaveAttribute("aria-valuetext", "09:30");
  },
};

export const TypeWithKeyboard: Story = {
  render: (args) => <Controlled {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const hours = canvas.getByRole("spinbutton", { name: `${words.time}, Hours` });
    const minutes = canvas.getByRole("spinbutton", { name: `${words.time}, Minutes` });
    await userEvent.tab();
    await expect(hours).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    await expect(args.onChange).toHaveBeenLastCalledWith("00:00");
    await userEvent.keyboard("14");
    await expect(args.onChange).toHaveBeenLastCalledWith("14:00");
    await waitFor(() => expect(minutes).toHaveFocus());
    await userEvent.keyboard("30");
    await expect(args.onChange).toHaveBeenLastCalledWith("14:30");
    await userEvent.keyboard("{ArrowDown}");
    await expect(args.onChange).toHaveBeenLastCalledWith("14:29");
    await userEvent.keyboard("{PageUp}");
    await expect(args.onChange).toHaveBeenLastCalledWith("14:39");
    await userEvent.keyboard("{ArrowLeft}");
    await expect(hours).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    await expect(args.onChange).toHaveBeenLastCalledWith("13:39");
    await userEvent.keyboard("{End}");
    await expect(args.onChange).toHaveBeenLastCalledWith("23:39");
    await userEvent.keyboard("{ArrowUp}");
    await expect(args.onChange).toHaveBeenLastCalledWith("00:39");
    await expect(hours).toHaveAttribute("aria-valuetext", "00:39");
    await userEvent.keyboard("{Backspace}");
    await expect(args.onChange).toHaveBeenLastCalledWith("");
    await userEvent.keyboard("2");
    await expect(args.onChange).toHaveBeenLastCalledWith("02:00");
    await userEvent.keyboard("5");
    await expect(args.onChange).toHaveBeenLastCalledWith("02:05");
    await waitFor(() => expect(minutes).toHaveFocus());
  },
};

export const Ukrainian: Story = {
  args: { label: words.chas, value: "18:45", locale: "uk" },
  globals: { locale: "uk" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("spinbutton", { name: `${words.chas}, Години` })).toHaveAttribute("aria-valuetext", "18:45");
    await expect(canvas.getByRole("button", { name: `Очистити: ${words.chas}` })).toBeInTheDocument();
  },
};

export const Invalid: Story = {
  args: { value: "23:50", error: words.late, required: true },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    for (const name of [`${words.time}, Hours`, `${words.time}, Minutes`]) {
      const spin = canvas.getByRole("spinbutton", { name });
      await expect(spin).toHaveAttribute("aria-invalid", "true");
      await expect(spin).toHaveAttribute("aria-required", "true");
      await expect(spin).toHaveAccessibleDescription(words.late);
    }
    await expect(canvas.queryByRole("button", { name: `Clear ${words.time}` })).toBeNull();
    canvas.getByRole("spinbutton", { name: `${words.time}, Hours` }).focus();
    await userEvent.keyboard("{Backspace}");
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

export const Disabled: Story = {
  args: { value: "08:00", disabled: true },
  play: async ({ args, canvasElement }) => {
    const hours = within(canvasElement).getByRole("spinbutton", { name: `${words.time}, Hours` });
    await expect(hours).toHaveAttribute("aria-disabled", "true");
    await expect(hours).toHaveAttribute("tabindex", "-1");
    hours.focus();
    await userEvent.keyboard("{ArrowUp}");
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};
