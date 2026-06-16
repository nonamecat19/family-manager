import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { View } from "react-native";
import { expect, fn, userEvent, within } from "storybook/test";

import { ColorPicker, type ColorPickerProps } from "./ColorPicker.tsx";

const words = { hue: "Color hue", shade: "Color saturation and brightness", hueUk: "Відтінок кольору", shadeUk: "Насиченість і яскравість кольору" } as const;

const meta = {
  title: "Pickers/ColorPicker",
  component: ColorPicker,
  args: { color: "#8A2BE2", onChange: fn(), hueLabel: words.hue, shadeLabel: words.shade },
  decorators: [
    (Story) => (
      <View style={{ width: "100%", maxWidth: 320 }}>
        <Story />
      </View>
    ),
  ],
} satisfies Meta<typeof ColorPicker>;

export default meta;

type Story = StoryObj<typeof meta>;

function Controlled(props: ColorPickerProps) {
  const [color, setColor] = useState(props.color);
  return (
    <ColorPicker
      {...props}
      color={color}
      onChange={(next) => {
        props.onChange(next);
        setColor(next);
      }}
    />
  );
}

export const Violet: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("slider", { name: words.hue })).toHaveAttribute("aria-valuetext", "#8A2BE2");
    await expect(canvas.getByRole("slider", { name: words.shade })).toHaveAttribute("aria-valuenow", "89");
  },
};

export const White: Story = { args: { color: "#FFFFFF" } };

export const AdjustWithKeyboard: Story = {
  args: { color: "#FF0000" },
  render: (args) => <Controlled {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const shade = canvas.getByRole("slider", { name: words.shade });
    const hue = canvas.getByRole("slider", { name: words.hue });
    await userEvent.tab();
    await expect(shade).toHaveFocus();
    await userEvent.keyboard("{PageDown}");
    await expect(args.onChange).toHaveBeenLastCalledWith("#E60000");
    await expect(shade).toHaveAttribute("aria-valuenow", "90");
    await userEvent.keyboard("{Home}");
    await expect(args.onChange).toHaveBeenLastCalledWith("#E6E6E6");
    await userEvent.keyboard("{End}");
    await userEvent.tab();
    await expect(hue).toHaveFocus();
    await userEvent.keyboard("{PageUp}{PageUp}{PageUp}{PageUp}");
    await expect(hue).toHaveAttribute("aria-valuenow", "120");
    await expect(args.onChange).toHaveBeenLastCalledWith("#00E600");
    await userEvent.keyboard("{End}");
    await expect(hue).toHaveAttribute("aria-valuenow", "359");
    await userEvent.keyboard("{Home}");
    await expect(hue).toHaveAttribute("aria-valuenow", "0");
  },
};

export const Ukrainian: Story = {
  args: { hueLabel: words.hueUk, shadeLabel: words.shadeUk },
  globals: { locale: "uk" },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("slider", { name: words.hueUk })).toBeInTheDocument();
  },
};
