import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Text } from "../text/Text.tsx";
import { ActionSheet } from "./ActionSheet.tsx";
import { Dialog } from "./Dialog.tsx";
import { PickerSheet } from "./PickerSheet.tsx";

const words = {
  note: "Weekend shopping",
  pin: "Pin to top",
  move: "Move to notebook",
  share: "Share",
  remove: "Move to trash",
  sort: "Sort by",
  updated: "Last edited",
  created: "Date created",
  title: "Title",
  titleHint: "A to Z",
  deleteTitle: "Delete this category?",
  deleteBody: "Transactions in it move to Other.",
  delete: "Delete",
  lead: "Choose what to do with this note.",
};

type Sort = "updated" | "created" | "title";

const meta = {
  title: "Overlays/ActionSheet",
  component: ActionSheet,
  subcomponents: { Dialog, PickerSheet },
  args: {
    visible: true,
    title: words.note,
    onClose: fn(),
    cancelLabel: undefined,
    children: undefined,
    testID: "actions",
    actions: [
      { key: "pin", label: words.pin, icon: "star", onPress: fn(), selected: true },
      { key: "move", label: words.move, icon: "notebook", onPress: fn() },
      { key: "share", label: words.share, icon: "users", onPress: fn(), disabled: true },
      { key: "trash", label: words.remove, icon: "trash", tone: "danger", onPress: fn() },
    ],
  },
} satisfies Meta<typeof ActionSheet>;

export default meta;

type Story = StoryObj<typeof meta>;

function page(canvasElement: HTMLElement) {
  return within(canvasElement.ownerDocument.body);
}

export const Actions: Story = {
  play: async ({ args, canvasElement }) => {
    const body = page(canvasElement);
    await body.findByRole("dialog", { name: words.note });
    await expect(body.getByTestId("actions-pin")).toHaveAttribute("aria-pressed", "true");
    await expect(body.getByTestId("actions-share")).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(body.getByRole("button", { name: words.move }));
    await expect(args.actions[1]!.onPress).toHaveBeenCalledOnce();
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

export const WithLead: Story = {
  args: { children: <Text variant="small" tone="muted">{words.lead}</Text>, cancelLabel: "Not now" },
};

const choose = fn();

export const Picking: Story = {
  render: (args) => (
    <PickerSheet<Sort>
      visible={args.visible}
      title={words.sort}
      value="updated"
      testID="sort"
      options={[
        { value: "updated", label: words.updated },
        { value: "created", label: words.created },
        { value: "title", label: words.title, description: words.titleHint },
      ]}
      onChange={choose}
      onClose={args.onClose}
    />
  ),
  play: async ({ args, canvasElement }) => {
    const body = page(canvasElement);
    await body.findByRole("radiogroup", { name: words.sort });
    const first = body.getByTestId("sort-updated");
    await expect(first).toHaveAttribute("aria-checked", "true");
    await expect(body.getByTestId("sort-created")).toHaveAttribute("tabindex", "-1");
    first.focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect(body.getByTestId("sort-created")).toHaveFocus();
    await userEvent.keyboard(" ");
    await expect(choose).toHaveBeenCalledWith("created");
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

export const Confirm: Story = {
  render: (args) => (
    <Dialog
      visible
      title={words.deleteTitle}
      message={words.deleteBody}
      confirmLabel={words.delete}
      cancelLabel={undefined}
      tone="danger"
      busy={false}
      onConfirm={args.onClose}
      onCancel={fn()}
      testID="confirm"
    />
  ),
  play: async ({ args, canvasElement }) => {
    const body = page(canvasElement);
    await body.findByRole("dialog", { name: words.deleteTitle });
    await userEvent.click(body.getByRole("button", { name: words.delete }));
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};
