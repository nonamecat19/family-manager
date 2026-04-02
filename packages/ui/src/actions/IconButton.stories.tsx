import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Inline } from "../layout/Box.tsx";
import { expectFocusRing, expectTarget } from "./expectTarget.ts";
import { TouchTargets } from "./Touchable.tsx";
import { IconButton, RoundButton } from "./IconButton.tsx";

const words = {
  back: "Back",
  close: "Close",
  more: "More actions",
  share: "Share",
} as const;

const meta = {
  title: "Components/IconButton",
  component: IconButton,
  subcomponents: { RoundButton },
  args: { icon: "gear-six", label: "Settings", onPress: fn() },
  decorators: [
    (Story) => (
      <TouchTargets coarse>
        <Story />
      </TouchTargets>
    ),
  ],
} satisfies Meta<typeof IconButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Plain: Story = {
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole("button", { name: "Settings" });
    await expectTarget(button);
    await userEvent.click(button);
    await expect(args.onPress).toHaveBeenCalledOnce();
  },
};

export const Badged: Story = { args: { icon: "tray", label: "Inbox", badge: true, weight: "fill", size: 22 } };

export const Tinted: Story = { args: { icon: "plus", label: "Add", color: "#8c491a" } };

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: "Settings" })).toHaveAttribute("aria-disabled", "true");
  },
};

export const Backgrounds: Story = {
  render: (args) => (
    <Inline gap="md">
      <IconButton icon="close" label={words.close} background="neutral" onPress={args.onPress} testID="close" />
      <IconButton icon="dots-three" label={words.more} background="translucent" onPress={args.onPress} />
      <RoundButton icon="back" label={words.back} onPress={args.onPress} testID="back" />
      <RoundButton icon="user-plus" label={words.share} tone="translucent" disabled onPress={args.onPress} />
    </Inline>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const name of [words.close, words.more, words.back]) await expectTarget(canvas.getByRole("button", { name }));
    await userEvent.tab();
    await expect(canvas.getByTestId("close")).toHaveFocus();
    await expectFocusRing(canvas.getByTestId("close"));
  },
};
