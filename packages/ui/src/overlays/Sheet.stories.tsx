import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { View } from "react-native";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { breakpoint } from "@fm/theme";

import { Button } from "../actions/Button.tsx";
import { TextField } from "../forms/TextField.tsx";
import { Text } from "../text/Text.tsx";
import { Dialog } from "./Dialog.tsx";
import { Sheet, type SheetProps } from "./Sheet.tsx";

const words = {
  open: "Plan this recipe",
  title: "Plan this recipe",
  body: "Pick a day and a meal. Everyone in the family sees the plan.",
  note: "Note for the cook",
  save: "Save plan",
  remove: "Remove from plan",
  confirm: "Remove this recipe from Tuesday?",
  confirmBody: "The shopping list keeps what you already bought.",
  line: (n: number) => `Ingredient ${n}`,
};

function Harness(props: Omit<SheetProps, "visible" | "onClose" | "children"> & { initiallyOpen?: boolean; onClose: () => void; nested?: boolean }) {
  const { initiallyOpen = true, onClose, nested = false, scroll, ...rest } = props;
  const [open, setOpen] = useState(initiallyOpen);
  const [confirming, setConfirming] = useState(false);
  return (
    <View>
      <Button title={words.open} onPress={() => setOpen(true)} testID="trigger" />
      <Sheet
        {...rest}
        scroll={scroll}
        visible={open}
        onClose={() => {
          onClose();
          setOpen(false);
        }}
        footer={<Button title={nested ? words.remove : words.save} onPress={() => (nested ? setConfirming(true) : setOpen(false))} tone={nested ? "danger" : "primary"} />}
      >
        <View style={{ gap: 12 }}>
          <Text variant="small" tone="muted">
            {words.body}
          </Text>
          <TextField label={words.note} value="" onChangeText={() => undefined} testID="note" />
          {scroll ? Array.from({ length: 30 }, (_, n) => <Text key={n}>{words.line(n + 1)}</Text>) : null}
        </View>
      </Sheet>
      <Dialog
        visible={confirming}
        title={words.confirm}
        message={words.confirmBody}
        confirmLabel={words.remove}
        tone="danger"
        onConfirm={() => setConfirming(false)}
        onCancel={() => setConfirming(false)}
        testID="confirm"
      />
    </View>
  );
}

const meta = {
  title: "Overlays/Sheet",
  component: Sheet,
  args: {
    visible: true,
    onClose: fn(),
    onDismissed: fn(),
    title: words.title,
    children: null,
    footer: undefined,
    scroll: false,
    side: false,
    testID: "sheet",
  },
  render: (args) => <Harness title={args.title} side={args.side} scroll={args.scroll} testID={args.testID} onClose={args.onClose} />,
} satisfies Meta<typeof Sheet>;

export default meta;

type Story = StoryObj<typeof meta>;

function page(canvasElement: HTMLElement) {
  return within(canvasElement.ownerDocument.body);
}

export const BottomSheet: Story = {
  play: async ({ args, canvasElement }) => {
    const body = page(canvasElement);
    const dialog = await body.findByRole("dialog", { name: words.title });
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

export const FocusReturnsToTrigger: Story = {
  render: (args) => (
    <Harness initiallyOpen={false} title={args.title} testID={args.testID} onClose={args.onClose} />
  ),
  play: async ({ canvasElement }) => {
    const body = page(canvasElement);
    const trigger = within(canvasElement).getByTestId("trigger");
    trigger.focus();
    await userEvent.keyboard("{Enter}");
    const dialog = await body.findByRole("dialog", { name: words.title });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    for (let step = 0; step < 6; step += 1) {
      await userEvent.tab();
      await expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

export const Scrolling: Story = { args: { scroll: true } };

export const DialogOnDesktop: Story = {
  globals: { viewport: { value: "desktop", isRotated: false } },
  play: async ({ args, canvasElement }) => {
    const body = page(canvasElement);
    await body.findByRole("dialog", { name: words.title });
    if (window.innerWidth < breakpoint.tablet) return;
    const close = await body.findByTestId("sheet-close", {}, { timeout: 4000 });
    await userEvent.click(close);
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

export const SidePanelOnDesktop: Story = {
  args: { side: true },
  globals: { viewport: { value: "desktop", isRotated: false } },
  play: async ({ args, canvasElement }) => {
    const body = page(canvasElement);
    const dialog = await body.findByRole("dialog", { name: words.title });
    if (window.innerWidth < breakpoint.desktop) return;
    await body.findByTestId("sheet-close", {}, { timeout: 4000 });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    const panel = body.getByTestId("sheet-close").closest("[data-testid=sheet]")!.firstElementChild!.getBoundingClientRect();
    await expect(panel.right).toBeCloseTo(window.innerWidth, 0);
    await expect(panel.height).toBeCloseTo(window.innerHeight, 0);
    await expect(args.onClose).not.toHaveBeenCalled();
  },
};

export const NestedConfirm: Story = {
  render: (args) => <Harness nested title={args.title} testID={args.testID} onClose={args.onClose} />,
  play: async ({ args, canvasElement }) => {
    const body = page(canvasElement);
    await body.findByRole("dialog", { name: words.title });
    await userEvent.click(body.getByRole("button", { name: words.remove }));
    const confirm = await body.findByRole("dialog", { name: words.confirm });
    await waitFor(() => expect(confirm.contains(document.activeElement)).toBe(true));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("dialog", { name: words.confirm })).toBeNull());
    await expect(body.getByRole("dialog", { name: words.title })).toBeInTheDocument();
    await expect(args.onClose).not.toHaveBeenCalled();
  },
};

export const Plain: Story = {
  render: (args) => (
    <Sheet {...args}>
      <Text variant="small" tone="muted">
        {words.body}
      </Text>
    </Sheet>
  ),
};
