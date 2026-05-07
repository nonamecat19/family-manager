import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";

import { Inline } from "../layout/Box.tsx";
import { Chip } from "./Chip.tsx";
import { expectFocusRing, expectTarget } from "./expectTarget.ts";
import { TouchTargets } from "./Touchable.tsx";

const words = {
  all: "All",
  food: "Food",
  home: "Home",
  travel: "Travel",
  archived: "Archived",
} as const;

const meta = {
  title: "Components/Chip",
  component: Chip,
  args: { label: "Food", active: false, onPress: fn() },
  argTypes: { tone: { control: "inline-radio", options: ["accent", "accent2"] } },
  decorators: [
    (Story) => (
      <TouchTargets coarse>
        <Story />
      </TouchTargets>
    ),
  ],
} satisfies Meta<typeof Chip>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Inactive: Story = {
  play: async ({ args, canvasElement }) => {
    const chip = within(canvasElement).getByRole("button", { name: "Food" });
    await expectTarget(chip);
    await userEvent.click(chip);
    await expect(args.onPress).toHaveBeenCalledOnce();
  },
};

export const Active: Story = { args: { active: true } };

export const ActiveAccent2: Story = { args: { active: true, tone: "accent2", testID: "chip" } };

export const Disabled: Story = { args: { disabled: true } };

function Filter() {
  const [value, setValue] = useState<keyof typeof words>("all");
  return (
    <Inline gap="sm" wrap>
      {(["all", "food", "home", "travel", "archived"] as const).map((key) => (
        <Chip key={key} label={words[key]} active={value === key} onPress={() => setValue(key)} testID={`chip-${key}`} />
      ))}
    </Inline>
  );
}

export const Group: Story = {
  render: () => <Filter />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: words.home }));
    await expect(canvas.getByTestId("chip-home")).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.getByTestId("chip-all")).toHaveAttribute("aria-pressed", "false");
    await userEvent.tab();
    await expectFocusRing(canvas.getByTestId("chip-travel"));
  },
};
