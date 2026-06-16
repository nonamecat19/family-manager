import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { DateField } from "./DateField";
import type { DateFieldProps } from "./types.ts";

const words = { due: "Due date", future: "Pick a day from today on", hint: "Leave empty for no deadline", termin: "Строк" } as const;

const meta = {
  title: "Pickers/DateField",
  component: DateField,
  args: {
    label: words.due,
    value: "",
    onChange: fn(),
    locale: "en",
    hint: undefined,
    error: undefined,
    required: false,
    disabled: false,
    min: undefined,
    max: undefined,
    testID: "due",
  },
} satisfies Meta<typeof DateField>;

export default meta;

type Story = StoryObj<typeof meta>;

function Controlled(props: DateFieldProps) {
  const [value, setValue] = useState(props.value);
  return (
    <DateField
      {...props}
      value={value}
      onChange={(next) => {
        props.onChange(next);
        setValue(next);
      }}
    />
  );
}

function day(weekday: string, date: string) {
  return new RegExp(`^${weekday},? ${date}$`);
}

function page(canvasElement: HTMLElement) {
  return within(canvasElement.ownerDocument.body);
}

export const Empty: Story = {
  args: { hint: words.hint },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole("button", { name: `${words.due}: Pick a date` });
    await expect(trigger).toHaveAttribute("aria-describedby");
    await expect(canvas.queryByRole("button", { name: `Clear ${words.due}` })).toBeNull();
  },
};

export const Filled: Story = {
  args: { value: "2026-03-14" },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: `${words.due}: 14 March 2026` })).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: `Clear ${words.due}` }));
    await expect(args.onChange).toHaveBeenCalledWith("");
  },
};

export const PickWithKeyboard: Story = {
  args: { value: "2026-03-14" },
  render: (args) => <Controlled {...args} />,
  play: async ({ args, canvasElement }) => {
    const body = page(canvasElement);
    const trigger = within(canvasElement).getByRole("button", { name: `${words.due}: 14 March 2026` });
    trigger.focus();
    await userEvent.keyboard("{Enter}");
    const dialog = await body.findByRole("dialog", { name: words.due });
    const grid = within(dialog).getByRole("grid", { name: "March 2026" });
    await waitFor(() => expect(within(grid).getByRole("gridcell", { name: day("Saturday", "14 March 2026") })).toHaveFocus());
    await expect(within(grid).getByRole("gridcell", { selected: true })).toHaveTextContent("14");
    await userEvent.keyboard("{ArrowRight}");
    await waitFor(() => expect(body.getByRole("gridcell", { name: day("Sunday", "15 March 2026") })).toHaveFocus());
    await userEvent.keyboard("{PageDown}");
    await waitFor(() => expect(body.getByRole("gridcell", { name: day("Wednesday", "15 April 2026") })).toHaveFocus());
    await expect(within(dialog).getByRole("grid", { name: "April 2026" })).toBeInTheDocument();
    await userEvent.keyboard("{Home}");
    await waitFor(() => expect(body.getByRole("gridcell", { name: day("Monday", "13 April 2026") })).toHaveFocus());
    await userEvent.keyboard("{ArrowUp}");
    await waitFor(() => expect(body.getByRole("gridcell", { name: day("Monday", "6 April 2026") })).toHaveFocus());
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await expect(args.onChange).toHaveBeenCalledWith("2026-04-06");
    await waitFor(() => expect(within(canvasElement).getByRole("button", { name: `${words.due}: 6 April 2026` })).toHaveFocus());
  },
};

export const EscapeKeepsTheValue: Story = {
  args: { value: "2026-03-14" },
  render: (args) => <Controlled {...args} />,
  play: async ({ args, canvasElement }) => {
    const body = page(canvasElement);
    const trigger = within(canvasElement).getByRole("button", { name: `${words.due}: 14 March 2026` });
    await userEvent.click(trigger);
    await body.findByRole("dialog", { name: words.due });
    await waitFor(() => expect(body.getByRole("gridcell", { name: day("Saturday", "14 March 2026") })).toHaveFocus());
    await userEvent.keyboard("{ArrowDown}");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await expect(args.onChange).not.toHaveBeenCalled();
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

export const OpenCalendar: Story = {
  args: { value: "2026-03-14" },
  play: async ({ canvasElement }) => {
    const body = page(canvasElement);
    await userEvent.click(within(canvasElement).getByRole("button", { name: `${words.due}: 14 March 2026` }));
    const dialog = await body.findByRole("dialog", { name: words.due });
    const headers = within(dialog).getAllByRole("columnheader");
    await expect(headers.map((header) => header.getAttribute("abbr"))).toEqual(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);
    await userEvent.click(within(dialog).getByRole("button", { name: "Next month" }));
    await expect(within(dialog).getByRole("grid", { name: "April 2026" })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Previous month" }));
    await expect(within(dialog).getByRole("grid", { name: "March 2026" })).toBeInTheDocument();
  },
};

export const Ukrainian: Story = {
  args: { label: words.termin, value: "2026-03-14", locale: "uk" },
  globals: { locale: "uk" },
  play: async ({ canvasElement }) => {
    const body = page(canvasElement);
    await userEvent.click(within(canvasElement).getByRole("button", { name: /^Строк: 14 березня 2026/ }));
    const dialog = await body.findByRole("dialog", { name: words.termin });
    const headers = within(dialog).getAllByRole("columnheader");
    await expect(headers[0]).toHaveAttribute("abbr", "Понеділок");
    await expect(headers[6]).toHaveAttribute("abbr", "Неділя");
    await expect(within(dialog).getByRole("grid", { name: /^Березень 2026/ })).toBeInTheDocument();
    await expect(within(dialog).getByRole("button", { name: "Наступний місяць" })).toBeInTheDocument();
  },
};

export const SundayFirstLocale: Story = {
  args: { value: "2026-03-14", locale: "en-US" },
  play: async ({ canvasElement }) => {
    const body = page(canvasElement);
    await userEvent.click(within(canvasElement).getByRole("button", { name: `${words.due}: March 14, 2026` }));
    const dialog = await body.findByRole("dialog", { name: words.due });
    await expect(within(dialog).getAllByRole("columnheader")[0]).toHaveAttribute("abbr", "Sunday");
  },
};

export const WithinRange: Story = {
  args: { value: "2026-03-14", min: "2026-03-10", max: "2026-03-20" },
  play: async ({ args, canvasElement }) => {
    const body = page(canvasElement);
    await userEvent.click(within(canvasElement).getByRole("button", { name: `${words.due}: 14 March 2026` }));
    const dialog = await body.findByRole("dialog", { name: words.due });
    await expect(within(dialog).getByRole("gridcell", { name: day("Monday", "9 March 2026") })).toHaveAttribute("aria-disabled", "true");
    await expect(within(dialog).getByRole("button", { name: "Next month" })).toHaveAttribute("aria-disabled", "true");
    await waitFor(() => expect(body.getByRole("gridcell", { name: day("Saturday", "14 March 2026") })).toHaveFocus());
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(body.getByRole("gridcell", { name: day("Friday", "20 March 2026") })).toHaveFocus());
    await userEvent.click(within(dialog).getByRole("gridcell", { name: day("Monday", "9 March 2026") }));
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

export const Invalid: Story = {
  args: { value: "2026-03-14", error: words.future, required: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole("button", { name: `${words.due}: 14 March 2026` });
    await expect(trigger).toHaveAttribute("aria-invalid", "true");
    await expect(trigger).toHaveAccessibleDescription(words.future);
    await expect(canvas.queryByRole("button", { name: `Clear ${words.due}` })).toBeNull();
  },
};

export const Disabled: Story = {
  args: { value: "2026-03-14", disabled: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: `${words.due}: 14 March 2026` })).toHaveAttribute("aria-disabled", "true");
  },
};
