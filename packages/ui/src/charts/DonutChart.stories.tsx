import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import type { ReactNode } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import type { Theme } from "@fm/theme";

import { Text } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";
import { PieChart } from "./deprecated.tsx";
import { DonutChart, type DonutSegment } from "./DonutChart.tsx";

const words = {
  label: "Spending by category in March",
  total: "₴18,400",
  spent: "spent",
  food: "Food",
  home: "Home",
  transport: "Transport",
  health: "Health",
  fun: "Fun",
  gifts: "Gifts",
  kids: "Kids",
  other: "Other",
};

const segments: DonutSegment[] = [
  { id: "food", label: words.food, value: 7200, valueText: "₴7,200" },
  { id: "home", label: words.home, value: 5100, valueText: "₴5,100" },
  { id: "transport", label: words.transport, value: 2700, valueText: "₴2,700" },
  { id: "health", label: words.health, value: 1800, valueText: "₴1,800" },
  { id: "fun", label: words.fun, value: 1600, valueText: "₴1,600" },
];

const eight: DonutSegment[] = [
  ...segments,
  { id: "gifts", label: words.gifts, value: 900, valueText: "₴900" },
  { id: "kids", label: words.kids, value: 700, valueText: "₴700" },
  { id: "other", label: words.other, value: 400, valueText: "₴400" },
];

const meta = {
  title: "Charts/DonutChart",
  component: DonutChart,
  subcomponents: { PieChart },
  args: {
    label: words.label,
    segments,
    size: 196,
    thickness: 26,
    centerValue: words.total,
    centerLabel: words.spent,
    legend: true,
    selectedId: null,
    onSelect: fn(),
    testID: "donut",
  },
} satisfies Meta<typeof DonutChart>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("group", { name: words.label })).toBeInTheDocument();
    await expect(canvas.getByRole("img", { name: /Food ₴7,200, 39%.*Fun ₴1,600, 9%/ })).toBeInTheDocument();
    await expect(canvas.queryByRole("tooltip")).toBeNull();
  },
};

export const PressedSegment: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Home, ₴5,100, 28%" }));
    await expect(args.onSelect).toHaveBeenCalledWith(segments[1]);
    const tooltip = await canvas.findByRole("tooltip");
    await expect(tooltip).toHaveTextContent("Home");
    await expect(tooltip).toHaveTextContent("₴5,100, 28%");
    await expect(canvas.getByRole("button", { name: /^Home/ })).toHaveAttribute("aria-pressed", "true");
  },
};

export const PressOnTheRing: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const graphic = canvas.getByRole("img", { name: new RegExp(`^${words.label}`) });
    const box = graphic.getBoundingClientRect();
    await userEvent.pointer({ keys: "[MouseLeft]", target: graphic.nextElementSibling as Element, coords: { clientX: box.left + box.width - 8, clientY: box.top + box.height / 2 } });
    await waitFor(() => expect(args.onSelect).toHaveBeenCalledWith(segments[0]));
    await expect(await canvas.findByRole("tooltip")).toHaveTextContent("Food");
  },
};

export const KeyboardShowsTheTooltip: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.tab();
    await expect(canvas.getByRole("button", { name: /^Food/ })).toHaveFocus();
    await expect(await canvas.findByRole("tooltip")).toHaveTextContent("₴7,200, 39%");
    await userEvent.tab();
    await waitFor(() => expect(canvas.getByRole("tooltip")).toHaveTextContent("Home"));
  },
};

export const EightSeries: Story = {
  args: { segments: eight, centerValue: "₴20,400" },
};

export const Selected: Story = {
  args: { selectedId: "transport" },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: /^Transport/ })).toHaveAttribute("aria-pressed", "true");
  },
};

export const OneSegment: Story = {
  args: { segments: [segments[0]!], centerValue: "₴7,200" },
};

export const NothingYet: Story = {
  args: { segments: segments.map((segment) => ({ ...segment, value: 0, valueText: "₴0" })), centerValue: "₴0", legend: false },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("img", { name: /Food ₴0, 0%/ })).toBeInTheDocument();
  },
};

function WithTheme({ children }: { children: (t: Theme) => ReactNode }) {
  return <>{children(useTheme())}</>;
}

export const Deprecated: Story = {
  render: () => (
    <WithTheme>
      {(t) => (
        <PieChart
          size={160}
          thickness={22}
          slices={[
            { key: "a", share: 0.6, color: t.series[0]!, label: words.food },
            { key: "b", share: 0.4, color: t.series[1]!, label: words.home },
          ]}
        >
          <Text variant="title">{words.total}</Text>
        </PieChart>
      )}
    </WithTheme>
  ),
};
