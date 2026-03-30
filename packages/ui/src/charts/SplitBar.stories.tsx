import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";

import { SplitBar, type SplitPart } from "./SplitBar.tsx";

const words = {
  label: "Who paid this month",
  olena: "Olena",
  taras: "Taras",
  shared: "Shared card",
};

const parts: SplitPart[] = [
  { id: "olena", label: words.olena, value: 9400, valueText: "₴9,400" },
  { id: "taras", label: words.taras, value: 6100, valueText: "₴6,100" },
  { id: "shared", label: words.shared, value: 2900, valueText: "₴2,900" },
];

const meta = {
  title: "Charts/SplitBar",
  component: SplitBar,
  args: { label: words.label, parts, height: 10, legend: true, testID: "split" },
} satisfies Meta<typeof SplitBar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("img", { name: "Who paid this month: Olena ₴9,400, 51%, Taras ₴6,100, 33%, Shared card ₴2,900, 16%" })).toBeInTheDocument();
  },
};

export const PressedPart: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /^Taras/ }));
    await expect(await canvas.findByRole("tooltip")).toHaveTextContent("Taras₴6,100, 33%");
    await expect(canvas.getByRole("button", { name: /^Taras/ })).toHaveAttribute("aria-pressed", "true");
  },
};

export const PressOnTheBar: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bar = canvas.getByRole("img");
    const box = bar.getBoundingClientRect();
    await userEvent.pointer({ keys: "[MouseLeft]", target: bar.nextElementSibling as Element, coords: { clientX: box.left + box.width - 4, clientY: box.top + box.height / 2 } });
    await waitFor(() => expect(canvas.getByRole("tooltip")).toHaveTextContent("Shared card"));
  },
};

export const KeyboardShowsTheTooltip: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.tab();
    await expect(await canvas.findByRole("tooltip")).toHaveTextContent("Olena");
  },
};

export const WithoutLegend: Story = {
  args: { legend: false, height: 6 },
};

export const Empty: Story = {
  args: { parts: parts.map((part) => ({ ...part, value: 0, valueText: "₴0" })) },
};
