import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { View } from "react-native";

import { Fab } from "./Fab.tsx";
import { expectTarget } from "./expectTarget.ts";
import { TouchTargets } from "./Touchable.tsx";

const meta = {
  title: "Components/Fab",
  component: Fab,
  args: { label: "New note", onPress: fn() },
  decorators: [
    (Story) => (
      <TouchTargets coarse>
        <View style={{ height: 160 }}>
          <Story />
        </View>
      </TouchTargets>
    ),
  ],
} satisfies Meta<typeof Fab>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const fab = within(canvasElement).getByRole("button", { name: "New note" });
    await expectTarget(fab);
    await userEvent.click(fab);
    await expect(args.onPress).toHaveBeenCalledOnce();
  },
};

export const CustomIcon: Story = { args: { label: "Scan a receipt", icon: "camera", testID: "scan" } };

export const Disabled: Story = { args: { disabled: true } };
