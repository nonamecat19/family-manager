import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { StackedBarChart, type BarPoint, type BarSeries } from "./StackedBarChart.tsx";

const words = {
  label: "Spending by month and member",
  olena: "Olena",
  taras: "Taras",
  shared: "Shared",
};

const series: BarSeries[] = [
  { id: "olena", label: words.olena },
  { id: "taras", label: words.taras },
  { id: "shared", label: words.shared },
];

const points: BarPoint[] = [
  { label: "Oct", values: [4200, 3100, 6900] },
  { label: "Nov", values: [3900, 2800, 7400] },
  { label: "Dec", values: [6100, 4500, 9800] },
  { label: "Jan", values: [3100, 2500, 6100] },
  { label: "Feb", values: [2900, 3300, 5800] },
  { label: "Mar", values: [4400, 2700, 7100] },
];

const hryvnia = (value: number) => `₴${value.toLocaleString("en-US")}`;

const meta = {
  title: "Charts/StackedBarChart",
  component: StackedBarChart,
  args: {
    label: words.label,
    points,
    series,
    formatValue: hryvnia,
    height: 150,
    activeIndex: undefined,
    onPressPoint: fn(),
    legend: true,
    testID: "bars",
  },
} satisfies Meta<typeof StackedBarChart>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("group", { name: words.label })).toBeInTheDocument();
    await expect(canvas.getByRole("button", { name: "Dec: Olena ₴6,100, Taras ₴4,500, Shared ₴9,800, total ₴20,400" })).toBeInTheDocument();
    await expect(canvas.getByRole("list")).toHaveTextContent("OlenaTarasShared");
    await userEvent.click(canvas.getByTestId("bars-legend-taras"));
    await expect(canvas.getByTestId("bars-legend-taras")).toHaveAttribute("aria-pressed", "true");
  },
};

export const PressedPoint: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId("bars-point-4"));
    await expect(await canvas.findByRole("tooltip")).toHaveTextContent("Feb");
    await userEvent.click(canvas.getByTestId("bars-point-4"));
    await waitFor(() => expect(canvas.queryByRole("tooltip")).toBeNull());
    await userEvent.click(canvas.getByTestId("bars-point-2"));
    await expect(args.onPressPoint).toHaveBeenCalledWith(2);
    const tooltip = await canvas.findByRole("tooltip");
    await expect(tooltip).toHaveTextContent("Dec");
    await expect(tooltip).toHaveTextContent("Shared₴9,800");
  },
};

export const KeyboardShowsTheTooltip: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.tab();
    await expect(canvas.getByTestId("bars-point-0")).toHaveFocus();
    await expect(await canvas.findByRole("tooltip")).toHaveTextContent("Oct");
    await userEvent.tab();
    await waitFor(() => expect(canvas.getByRole("tooltip")).toHaveTextContent("Nov"));
  },
};

export const ActivePoint: Story = {
  args: { activeIndex: 5 },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId("bars-point-5")).toHaveAttribute("aria-pressed", "true");
  },
};

export const EmptyMonths: Story = {
  args: { points: points.map((point, index) => (index % 2 === 0 ? { ...point, values: [0, 0, 0] } : point)), legend: false },
};

export const ManySeries: Story = {
  args: {
    series: ["Food", "Home", "Transport", "Health", "Fun", "Gifts", "Kids", "Other"].map((label) => ({ id: label, label })),
    points: points.map((point, index) => ({ ...point, values: [5, 4, 3, 2, 2, 1, 1, 1].map((value) => value * (index + 3) * 100) })),
  },
};
