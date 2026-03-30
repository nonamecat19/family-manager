import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { ChartLegend } from "./Legend.tsx";

const items = ["Food", "Home", "Transport", "Health", "Fun", "Gifts", "Kids", "Other"].map((label) => ({ id: label.toLowerCase(), label }));

const meta = {
  title: "Charts/ChartLegend",
  component: ChartLegend,
  args: { items, layout: "wrap", selectedId: null, onSelect: undefined, onActive: undefined, testID: "legend" },
  argTypes: { layout: { control: "inline-radio", options: ["wrap", "list"] } },
} satisfies Meta<typeof ChartLegend>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Wrapped: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole("listitem")).toHaveLength(8);
    await expect(canvas.queryByRole("button")).toBeNull();
  },
};

export const ListWithValues: Story = {
  args: {
    layout: "list",
    items: items.slice(0, 4).map((item, index) => ({ ...item, value: `₴${(4 - index) * 1200}` })),
  },
};

export const Selectable: Story = {
  args: { layout: "list", selectedId: "home", onSelect: fn(), onActive: fn(), items: items.slice(0, 4) },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: "Home" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(canvas.getByRole("button", { name: "Health" }));
    await expect(args.onSelect).toHaveBeenCalledWith("health");
    canvas.getByRole("button", { name: "Food" }).focus();
    await waitFor(() => expect(args.onActive).toHaveBeenCalledWith("food"));
  },
};
