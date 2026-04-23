import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";

import { FontScaleProvider } from "../fontScale.tsx";
import { LongTextFrame } from "../longText/frame.tsx";
import { layoutProblems } from "../longText/fit.ts";
import { Stack } from "../layout/Box.tsx";
import { Button } from "./Button.tsx";
import { SegTabs } from "./SegTabs.tsx";
import { expectFocusRing, expectTarget } from "./expectTarget.ts";
import { TouchTargets } from "./Touchable.tsx";

const periods = ["week", "month", "year"] as const;
type Period = (typeof periods)[number];

const words = { after: "Apply" } as const;

const meta = {
  title: "Components/SegTabs",
  component: SegTabs<Period>,
  args: {
    options: periods,
    value: "month",
    labels: { week: "Week", month: "Month", year: "Year" },
    onChange: fn(),
    testID: "period",
  },
  decorators: [
    (Story) => (
      <TouchTargets coarse>
        <Story />
      </TouchTargets>
    ),
  ],
} satisfies Meta<typeof SegTabs<Period>>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("tablist")).toBeInTheDocument();
    await expect(canvas.getByRole("tab", { name: "Month" })).toHaveAttribute("aria-selected", "true");
    await expectTarget(canvas.getByRole("tab", { name: "Week" }));
    await userEvent.click(canvas.getByRole("tab", { name: "Year" }));
    await expect(args.onChange).toHaveBeenCalledWith("year");
  },
};

export const Ukrainian: Story = {
  args: { labels: { week: "Тиждень", month: "Місяць", year: "Рік" } },
};

function Controlled(props: { labels: Record<Period, string>; testID?: string }) {
  const [value, setValue] = useState<Period>("week");
  return (
    <Stack gap="md">
      <SegTabs options={periods} value={value} onChange={setValue} labels={props.labels} testID={props.testID} />
      <Button title={words.after} onPress={() => setValue("week")} testID="after" />
    </Stack>
  );
}

export const ArrowKeys: Story = {
  render: (args) => <Controlled labels={args.labels} testID={args.testID} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.tab();
    await expect(canvas.getByTestId("period-week")).toHaveFocus();
    await expectFocusRing(canvas.getByTestId("period-week"));
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByTestId("period-month")).toHaveFocus();
    await expect(canvas.getByTestId("period-month")).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    await expect(canvas.getByTestId("period-year")).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{Home}");
    await expect(canvas.getByTestId("period-week")).toHaveFocus();
    await expect(canvas.getByTestId("period-month")).toHaveAttribute("tabindex", "-1");
    await userEvent.tab();
    await expect(canvas.getByTestId("after")).toHaveFocus();
    await userEvent.tab({ shift: true });
    await expect(canvas.getByTestId("period-week")).toHaveFocus();
  },
};

export const LargeFont: Story = {
  args: { labels: { week: "Цього тижня", month: "Цього місяця", year: "Цього року" } },
  render: (args) => (
    <FontScaleProvider scale={2}>
      <LongTextFrame narrow>
        <SegTabs options={periods} value={args.value} onChange={args.onChange} labels={args.labels} testID={args.testID} />
      </LongTextFrame>
    </FontScaleProvider>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const tops = periods.map((period) => Math.round(canvas.getByTestId(`period-${period}`).getBoundingClientRect().top));
    await expect(new Set(tops).size).toBe(1);
    await expect(layoutProblems(canvas.getByRole("tablist"))).toEqual([]);
  },
};
