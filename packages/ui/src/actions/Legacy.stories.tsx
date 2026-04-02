import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { DangerLink, DashedButton, InlineAction, OutlineButton, PillButton, PrimaryButton } from "./deprecated.tsx";
import { expectTarget } from "./expectTarget.ts";
import { TouchTargets } from "./Touchable.tsx";

const words = {
  continue: "Continue",
  open: "Open in browser",
  dashed: "Add a category",
  pill: "Not now",
  danger: "Sign out",
  restore: "Restore",
  purge: "Delete forever",
  disabled: "Waiting",
} as const;

const meta = {
  title: "Components/Legacy buttons",
  component: PrimaryButton,
  subcomponents: { OutlineButton, DashedButton, PillButton, DangerLink, InlineAction },
  args: { title: "Continue", onPress: fn() },
  decorators: [
    (Story) => (
      <TouchTargets coarse>
        <Story />
      </TouchTargets>
    ),
  ],
} satisfies Meta<typeof PrimaryButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const All: Story = {
  render: (args) => (
    <Stack gap="md">
      <PrimaryButton title={words.continue} onPress={args.onPress} testID="primary" />
      <PrimaryButton title={words.disabled} onPress={args.onPress} disabled className="self-start px-6" />
      <OutlineButton title={words.open} onPress={args.onPress} className="self-start" testID="outline" />
      <OutlineButton title={words.disabled} onPress={args.onPress} disabled />
      <DashedButton title={words.dashed} onPress={args.onPress} className="mx-2" testID="dashed" />
      <PillButton title={words.pill} onPress={args.onPress} testID="pill" />
      <DangerLink title={words.danger} onPress={args.onPress} testID="danger" />
      <Stack direction="row" gap="lg">
        <InlineAction label={words.restore} onPress={args.onPress} testID="restore" />
        <InlineAction label={words.purge} tone="danger" onPress={args.onPress} />
        <InlineAction label={words.disabled} disabled onPress={args.onPress} />
      </Stack>
    </Stack>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    for (const name of [words.continue, words.open, words.dashed, words.pill, words.danger, words.restore, words.purge]) {
      await expectTarget(canvas.getByRole("button", { name }));
    }
    await userEvent.click(canvas.getByTestId("restore"));
    await expect(args.onPress).toHaveBeenCalledOnce();
  },
};
