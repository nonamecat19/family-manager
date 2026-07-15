import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { View } from "react-native";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { Toast } from "./Toast.tsx";

const words = {
  saved: "Saved on this device. It sends when you are online.",
  trashed: "The note is in the trash.",
  undo: "Undo",
  failed: "Could not connect over Bluetooth. Move closer and try again.",
  reopen: "Reopen task",
};

const meta = {
  title: "Overlays/Toast",
  component: Toast,
  args: {
    message: words.trashed,
    actionLabel: words.undo,
    onAction: fn(),
    onDismiss: undefined,
    duration: undefined,
    tone: "default",
    floating: false,
    testID: "toast",
  },
} satisfies Meta<typeof Toast>;

export default meta;

type Story = StoryObj<typeof meta>;

export const WithAction: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("status")).toHaveTextContent(words.trashed);
    await userEvent.click(canvas.getByRole("button", { name: words.undo }));
    await expect(args.onAction).toHaveBeenCalledOnce();
  },
};

export const Dismissible: Story = {
  args: { message: words.saved, actionLabel: undefined, onAction: undefined, onDismiss: fn() },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Close" }));
    await expect(args.onDismiss).toHaveBeenCalledOnce();
  },
};

export const TimesOut: Story = {
  args: { message: words.saved, actionLabel: undefined, onAction: undefined, onDismiss: fn(), duration: 200 },
  play: async ({ args }) => {
    await waitFor(() => expect(args.onDismiss).toHaveBeenCalledOnce());
  },
};

export const Failure: Story = {
  args: { message: words.failed, actionLabel: words.reopen, tone: "danger" },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("alert")).toHaveTextContent(words.failed);
  },
};

export const LongActionAtLargeText: Story = {
  args: { message: words.failed, actionLabel: words.reopen },
  globals: { textSize: "2" },
  play: async ({ canvasElement }) => {
    const toast = within(canvasElement).getByTestId("toast");
    const action = within(toast).getByRole("button", { name: words.reopen });
    await expect(action.getBoundingClientRect().right).toBeLessThanOrEqual(toast.getBoundingClientRect().right + 1);
  },
};

export const Floating: Story = {
  args: { floating: true },
  decorators: [
    (Story) => (
      <View style={{ height: 240 }}>
        <Story />
      </View>
    ),
  ],
};
