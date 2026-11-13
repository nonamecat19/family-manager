import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { Checkbox, RadioGroup, Switch } from "./Choice.tsx";

const words = {
  remind: "Remind me the day before",
  remindHint: "At 9:00 in your time zone",
  share: "Share with the family",
  repeat: "Repeat",
  never: "Never",
  weekly: "Every week",
  monthly: "Every month",
  yearly: "Every year",
  yearlyHint: "Available with a birthday",
} as const;

const meta = {
  title: "Forms/Choice",
  component: Checkbox,
  subcomponents: { Switch, RadioGroup },
  args: { label: "Bought", checked: false, onChange: fn(), testID: "bought" },
} satisfies Meta<typeof Checkbox>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Unchecked: Story = {
  play: async ({ args, canvasElement }) => {
    const box = within(canvasElement).getByRole("checkbox", { name: "Bought" });
    await expect(box).toHaveAttribute("aria-checked", "false");
    await userEvent.tab();
    await userEvent.keyboard(" ");
    await expect(args.onChange).toHaveBeenCalledWith(true);
  },
};

export const Checked: Story = { args: { checked: true, hint: "Olena, yesterday" } };

export const Disabled: Story = { args: { disabled: true } };

type Repeat = "never" | "weekly" | "monthly" | "yearly";

function Form() {
  const [remind, setRemind] = useState(true);
  const [share, setShare] = useState(false);
  const [repeat, setRepeat] = useState<Repeat>("weekly");
  return (
    <Stack gap="md">
      <Switch label={words.remind} hint={words.remindHint} value={remind} onValueChange={setRemind} testID="remind" />
      <Switch label={words.share} value={share} onValueChange={setShare} disabled />
      <RadioGroup
        label={words.repeat}
        value={repeat}
        onChange={setRepeat}
        testID="repeat"
        options={[
          { value: "never", label: words.never },
          { value: "weekly", label: words.weekly },
          { value: "monthly", label: words.monthly },
          { value: "yearly", label: words.yearly, hint: words.yearlyHint, disabled: true },
        ]}
      />
    </Stack>
  );
}

export const SwitchesAndRadios: Story = {
  render: () => <Form />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const remind = canvas.getByRole("switch", { name: words.remind });
    await expect(remind).toBeChecked();
    await userEvent.click(remind);
    await expect(remind).not.toBeChecked();
    await expect(canvas.getByRole("radiogroup", { name: words.repeat })).toBeInTheDocument();
    const weekly = canvas.getByRole("radio", { name: words.weekly });
    await expect(weekly).toHaveAttribute("aria-checked", "true");
    weekly.focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect(canvas.getByRole("radio", { name: words.monthly })).toHaveFocus();
    await expect(canvas.getByRole("radio", { name: words.monthly })).toHaveAttribute("aria-checked", "true");
    await userEvent.keyboard("{ArrowDown}");
    await expect(canvas.getByRole("radio", { name: words.never })).toHaveAttribute("aria-checked", "true");
  },
};

export const AllControls: Story = {
  render: (args) => (
    <Stack gap="md">
      <Checkbox label={args.label} checked hint={words.remindHint} disabled={false} onChange={args.onChange} testID="all-check" />
      <Switch label={words.remind} hint={words.remindHint} value disabled={false} onValueChange={args.onChange} testID="all-switch" />
      <RadioGroup
        label={words.repeat}
        value={null}
        onChange={args.onChange}
        testID="all-repeat"
        options={[
          { value: "never", label: words.never },
          { value: "weekly", label: words.weekly, hint: words.yearlyHint, disabled: true },
        ]}
      />
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("checkbox", { name: "Bought" })).toHaveAccessibleDescription(words.remindHint);
    await expect(canvas.getByRole("radio", { name: words.weekly })).toHaveAccessibleDescription(words.yearlyHint);
  },
};
