import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";

import { Slider } from "./Slider.tsx";
import { Stepper } from "./Stepper.tsx";

const words = { volume: "Reminder volume", servings: "servings" } as const;

const meta = {
  title: "Forms/Stepper",
  component: Stepper,
  subcomponents: { Slider },
  args: { label: "servings", value: 4, min: 1, max: 12, compact: false, onChange: fn(), testID: "servings" },
} satisfies Meta<typeof Stepper>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Increase servings" }));
    await expect(args.onChange).toHaveBeenCalledWith(5);
    await userEvent.click(canvas.getByRole("button", { name: "Decrease servings" }));
    await expect(args.onChange).toHaveBeenLastCalledWith(3);
  },
};

export const Compact: Story = { args: { compact: true } };

export const AtTheLimit: Story = {
  args: { value: 1 },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: "Decrease servings" })).toHaveAttribute("aria-disabled", "true");
  },
};

function Volume() {
  const [value, setValue] = useState(40);
  return (
    <Slider
      label={words.volume}
      value={value}
      onChange={setValue}
      min={0}
      max={100}
      step={5}
      valueText={(next) => `${next}%`}
      testID="volume"
    />
  );
}

export const SliderKeyboard: Story = {
  render: () => <Volume />,
  play: async ({ canvasElement }) => {
    const slider = within(canvasElement).getByRole("slider", { name: words.volume });
    await expect(slider).toHaveAttribute("aria-valuenow", "40");
    await expect(slider).toHaveAttribute("aria-valuetext", "40%");
    slider.focus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}");
    await expect(slider).toHaveAttribute("aria-valuenow", "50");
    await userEvent.keyboard("{PageDown}");
    await expect(slider).toHaveAttribute("aria-valuenow", "40");
    await userEvent.keyboard("{End}");
    await expect(slider).toHaveAttribute("aria-valuenow", "100");
    await userEvent.keyboard("{Home}");
    await expect(slider).toHaveAttribute("aria-valuenow", "0");
  },
};

export const SliderDisabled: Story = {
  render: (args) => (
    <Slider label={words.volume} value={30} onChange={args.onChange} min={0} max={60} step={10} valueText={(next) => `${next}%`} disabled testID="muted" />
  ),
};
