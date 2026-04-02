import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Icon } from "../icons.tsx";
import { Stack } from "../layout/Box.tsx";
import { Button, type ButtonTone } from "./Button.tsx";
import { expectFocusRing, expectTarget } from "./expectTarget.ts";
import { TouchTargets } from "./Touchable.tsx";

const words = {
  primary: "Save",
  secondary: "Later",
  outline: "Edit",
  dashed: "Add category",
  quiet: "Cancel",
  danger: "Delete",
  link: "Show more",
  dangerLink: "Leave the family",
  small: "Small",
  medium: "Medium",
  large: "Large",
  add: "Add expense",
} as const;

const tones: ButtonTone[] = ["primary", "secondary", "outline", "dashed", "quiet", "danger", "link", "dangerLink"];

const meta = {
  title: "Components/Button",
  component: Button,
  args: { title: "Save", onPress: fn(), testID: "save" },
  argTypes: {
    tone: { control: "inline-radio", options: tones },
    size: { control: "inline-radio", options: ["sm", "md", "lg"] },
  },
} satisfies Meta<typeof Button>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Primary: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Save" }));
    await expect(args.onPress).toHaveBeenCalledOnce();
  },
};

export const Danger: Story = { args: { title: "Delete", tone: "danger" } };

export const Quiet: Story = { args: { title: "Cancel", tone: "quiet" } };

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
  },
};

export const Busy: Story = { args: { busy: true } };

export const LongUkrainian: Story = {
  args: { title: "Зберегти зміни та повідомити всіх учасників родини" },
};

export const Tones: Story = {
  decorators: [
    (Story) => (
      <TouchTargets coarse>
        <Story />
      </TouchTargets>
    ),
  ],
  render: (args) => (
    <Stack gap="sm" align="start">
      {tones.map((tone) => (
        <Button key={tone} title={words[tone]} tone={tone} onPress={args.onPress} />
      ))}
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    for (const tone of tones) await expectTarget(within(canvasElement).getByRole("button", { name: words[tone] }));
  },
};

export const Sizes: Story = {
  decorators: [
    (Story) => (
      <TouchTargets coarse>
        <Story />
      </TouchTargets>
    ),
  ],
  render: (args) => (
    <Stack gap="sm" align="start">
      <Button title={words.small} size="sm" onPress={args.onPress} testID="button-sm" />
      <Button title={words.medium} size="md" onPress={args.onPress} />
      <Button title={words.large} size="lg" onPress={args.onPress} />
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("button-sm")).toBeInTheDocument();
    for (const name of [words.small, words.medium, words.large]) await expectTarget(canvas.getByRole("button", { name }));
  },
};

export const WithIcon: Story = {
  render: (args) => (
    <Button
      title={words.add}
      onPress={args.onPress}
      icon={(color, size) => <Icon name="plus" color={color} size={size} />}
    />
  ),
};

export const Loading: Story = {
  args: { loading: true },
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole("button", { name: "Save" });
    await expect(button).toHaveAttribute("aria-busy", "true");
    await expect(button).toHaveAttribute("aria-disabled", "true");
  },
};

export const KeyboardFocus: Story = {
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole("button", { name: "Save" });
    await userEvent.tab();
    await expect(button).toHaveFocus();
    await expectFocusRing(button);
    await userEvent.keyboard("{Enter}");
    await expect(args.onPress).toHaveBeenCalledOnce();
    await userEvent.click(button);
    await expect(getComputedStyle(button).outlineStyle).not.toBe("solid");
  },
};
