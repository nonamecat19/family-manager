import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { Figures, GroupSplitCard, InsightCard, MemberCard, MonthStepper, PeriodStepper, ScopeSwitcher, SpendingBars, SpendingDonut, SplitCard } from "./insights.tsx";

const meta = {
  title: "Finance/Insights",
  component: SplitCard,
  subcomponents: { PeriodStepper, MonthStepper, ScopeSwitcher, SpendingDonut, SpendingBars, MemberCard, GroupSplitCard, InsightCard, Figures },
  args: {
    title: "Who spent",
    total: "₴1 234 567,89",
    highlightId: "olena",
    members: [
      { id: "olena", name: "Olena", amount: "₴934 567,89", value: 934_567, colorStep: 0 },
      { id: "taras", name: "Taras", amount: "₴300 000", value: 300_000, colorStep: 1 },
    ],
  },
} satisfies Meta<typeof SplitCard>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Insights: Story = {
  render: function Render(args) {
    return (
      <Stack gap="md">
        <ScopeSwitcher
          label="Family"
          balance="₴1 234 567,89"
          scopes={[
            { id: "family", label: "All 2" },
            { id: "olena", label: "Olena", avatar: { name: "Olena", index: 0 } },
            { id: "taras", label: "Taras", avatar: { name: "Taras", index: 1 } },
          ]}
          value="family"
          onChange={fn()}
          onExpand={fn()}
        />
        <PeriodStepper label="December 2026" prevLabel="Back" nextLabel="Next" onPrev={fn()} onNext={fn()} nextDisabled total="$12,000.00" subtitle="5 groups" />
        <MonthStepper year={2026} month={12} label="December 2026" prevLabel="Previous month" nextLabel="Next month" onChange={fn()} nextDisabled={false} total="€980.50" />
        <SpendingDonut
          label="Spending by group"
          slices={[
            { id: "home", label: "Home", value: 600, valueText: "₴600", colorStep: 0 },
            { id: "food", label: "Food", value: 300, valueText: "₴300", colorStep: 1 },
          ]}
          centerValue="₴900"
          centerLabel="2 groups"
          size={150}
          thickness={28}
          legend
          onSelect={fn()}
        />
        <SpendingBars
          label="Spending by member"
          points={[
            { label: "Oct", values: [400, 200] },
            { label: "Nov", values: [300, 500] },
            { label: "Dec", values: [100, 50] },
          ]}
          series={[
            { id: "olena", label: "Olena", colorStep: 0 },
            { id: "taras", label: "Taras", colorStep: 1 },
          ]}
          activeIndex={2}
          formatValue={(value) => `₴${value}`}
          height={120}
        />
        <SplitCard title={args.title} total={args.total} members={args.members} highlightId={args.highlightId} />
        <GroupSplitCard
          groups={[
            { id: "home", name: "Home", total: "₴600", parts: [{ id: "o", label: "Olena", value: 400, valueText: "₴400", colorStep: 0 }, { id: "t", label: "Taras", value: 200, colorStep: 1 }] },
          ]}
        />
        <MemberCard
          name="Olena"
          index={0}
          meta="Full access · 1 private account"
          ownerLabel="Owner"
          figures={[
            { label: "Spending", value: "₴934 567,89" },
            { label: "Share", value: "76%" },
            { label: "Transactions", value: "42", tone: "default" },
          ]}
          onPress={fn()}
        />
        <Figures items={[{ label: "Profit", value: "−$1,200.00", tone: "negative" }, { label: "Value", value: "+€80.00", tone: "positive" }]} framed />
        <InsightCard title="Food is up" body="₴4 000 this month against ₴3 000 in November." icon="trend-up" />
      </Stack>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: "Next" })).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(canvas.getByRole("button", { name: "Next month" }));
  },
};
