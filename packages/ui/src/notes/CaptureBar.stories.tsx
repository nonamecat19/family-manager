import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { CaptureBar } from "./NoteSummary.tsx";

const meta = {
  title: "Notes/CaptureBar",
  component: CaptureBar,
  args: { value: "", placeholder: "Anything worth keeping", submitLabel: "Save note", onChangeText: fn(), onSubmit: fn() },
} satisfies Meta<typeof CaptureBar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: "Save note" })).toHaveAttribute("aria-disabled", "true");
    await userEvent.type(canvas.getByRole("textbox", { name: "Anything worth keeping" }), "M{Enter}");
    await expect(args.onChangeText).toHaveBeenCalledWith("M");
    await expect(args.onSubmit).not.toHaveBeenCalled();
  },
};

export const Filled: Story = {
  args: { value: "Buy milk" },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Save note" }));
    await expect(args.onSubmit).toHaveBeenCalledOnce();
  },
};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: { value: "Забрати посилку з пошти до шостої вечора", placeholder: "Усе, що варто зберегти", submitLabel: "Зберегти нотатку" },
};

export const Dock: Story = {
  args: {
    value: "",
    audience: { label: "Everyone in the family will see this note", shared: true },
    checklist: { label: "Checklist", active: true, onToggle: fn(), testID: "capture-checklist" },
    photo: { label: "Add a photo", onPress: fn(), testID: "capture-photo" },
    expand: { label: "Quick capture", onPress: fn(), testID: "capture-open" },
    inputTestID: "capture-field",
    submitTestID: "capture-field-save",
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Everyone in the family will see this note")).toBeVisible();
    const toggle = canvas.getByRole("button", { name: "Checklist" });
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(toggle);
    await expect(args.checklist?.onToggle).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Add a photo" }));
    await expect(args.photo?.onPress).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Quick capture" }));
    await expect(args.expand?.onPress).toHaveBeenCalledOnce();
  },
};
