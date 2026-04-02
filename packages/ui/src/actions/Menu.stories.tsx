import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { Inline } from "../layout/Box.tsx";
import { Menu } from "./Menu.tsx";
import { expectTarget } from "./expectTarget.ts";
import { TouchTargets } from "./Touchable.tsx";

const meta = {
  title: "Components/Menu",
  component: Menu,
  args: {
    label: "Note actions",
    testID: "menu",
    items: [
      { key: "pin", label: "Pin", icon: "star", onSelect: fn() },
      { key: "move", label: "Move to notebook", icon: "folder-simple", onSelect: fn() },
      { key: "archive", label: "Archive", icon: "archive", onSelect: fn(), disabled: true },
      { key: "delete", label: "Delete", icon: "trash", tone: "danger", onSelect: fn() },
    ],
  },
  decorators: [
    (Story) => (
      <TouchTargets coarse>
        <Inline justify="end">
          <Story />
        </Inline>
      </TouchTargets>
    ),
  ],
} satisfies Meta<typeof Menu>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Closed: Story = {
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole("button", { name: "Note actions" });
    await expectTarget(trigger);
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  },
};

export const PickWithPointer: Story = {
  play: async ({ args, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(page.getByRole("button", { name: "Note actions" }));
    await expect(await page.findByRole("menu", { name: "Note actions" })).toBeInTheDocument();
    await userEvent.click(page.getByRole("menuitem", { name: "Move to notebook" }));
    await expect(args.items[1]!.onSelect).toHaveBeenCalledOnce();
    await waitFor(() => expect(page.queryByRole("menu")).toBeNull());
  },
};

export const PickWithKeyboard: Story = {
  play: async ({ args, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const trigger = page.getByRole("button", { name: "Note actions" });
    await userEvent.tab();
    await expect(trigger).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(page.getByRole("menuitem", { name: "Pin" })).toHaveFocus());
    await userEvent.keyboard("{ArrowDown}");
    await expect(page.getByRole("menuitem", { name: "Move to notebook" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    await expect(page.getByRole("menuitem", { name: "Delete" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    await expect(page.getByRole("menuitem", { name: "Pin" })).toHaveFocus();
    await userEvent.keyboard("{End}{Enter}");
    await expect(args.items[3]!.onSelect).toHaveBeenCalledOnce();
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

export const EscapeCloses: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const trigger = page.getByRole("button", { name: "Note actions" });
    await userEvent.click(trigger);
    await expect(await page.findByRole("menu")).toBeInTheDocument();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("menu")).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

export const Open: Story = {
  args: { icon: "dots-six-vertical" },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(page.getByRole("button", { name: "Note actions" }));
    for (const item of await page.findAllByRole("menuitem")) await expectTarget(item);
  },
};
