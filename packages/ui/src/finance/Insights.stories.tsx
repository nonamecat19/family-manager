import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { Figures, GroupSplitCard, InsightCard, MemberCard, MonthStepper, PeriodStepper, ScopeSwitcher, SpendingBars, SpendingDonut, SplitCard } from "./insights.tsx";

const scopeSwitcherLabel = "Family";
const scopeSwitcherScopes = [
  { id: "family", label: "All 2" },
  { id: "olena", label: "Olena", avatar: { name: "Olena", index: 0 } },
  { id: "taras", label: "Taras", avatar: { name: "Taras", index: 1 } },
] as const;
const periodStepperLabel = "December 2026";
const periodStepperPrevLabel = "Back";
const periodStepperNextLabel = "Next";
const periodStepperTotal = "$12,000.00";
const periodStepperSubtitle = "5 groups";
const monthStepperLabel = "December 2026";
const monthStepperPrevLabel = "Previous month";
const monthStepperNextLabel = "Next month";
const monthStepperTotal = "€980.50";
const spendingDonutLabel = "Spending by group";
const spendingDonutSlices = [
  { id: "home", label: "Home", value: 600, valueText: "₴600", colorStep: 0 },
  { id: "food", label: "Food", value: 300, valueText: "₴300", colorStep: 1 },
] as const;
const spendingDonutCenterLabel = "2 groups";
const spendingBarsLabel = "Spending by member";
const spendingBarsPoints = [
  { label: "Oct", values: [400, 200] },
  { label: "Nov", values: [300, 500] },
  { label: "Dec", values: [100, 50] },
] as const;
const spendingBarsSeries = [
  { id: "olena", label: "Olena", colorStep: 0 },
  { id: "taras", label: "Taras", colorStep: 1 },
] as const;
const groupSplitCardGroups = [
  { id: "home", name: "Home", total: "₴600", parts: [{ id: "o", label: "Olena", value: 400, valueText: "₴400", colorStep: 0 }, { id: "t", label: "Taras", value: 200, colorStep: 1 }] },
] as const;
const memberCardOwnerLabel = "Owner";
const memberCardFigures = [
  { label: "Spending", value: "₴934 567,89" },
  { label: "Share", value: "76%" },
  { label: "Transactions", value: "42", tone: "default" },
] as const;
const figuresItems = [{ label: "Profit", value: "−$1,200.00", tone: "negative" }, { label: "Value", value: "+€80.00", tone: "positive" }] as const;
const insightCardTitle = "Food is up";
const insightCardBody = "₴4 000 this month against ₴3 000 in November.";
const insightCardIcon = "trend-up";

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
            label={scopeSwitcherLabel}
            balance="₴1 234 567,89"
            scopes={scopeSwitcherScopes}
            value="family"
            onChange={fn()}
            onExpand={fn()}
          />
          <PeriodStepper label={periodStepperLabel} prevLabel={periodStepperPrevLabel} nextLabel={periodStepperNextLabel} onPrev={fn()} onNext={fn()} nextDisabled total={periodStepperTotal} subtitle={periodStepperSubtitle} />
          <MonthStepper year={2026} month={12} label={monthStepperLabel} prevLabel={monthStepperPrevLabel} nextLabel={monthStepperNextLabel} onChange={fn()} nextDisabled={false} total={monthStepperTotal} />
          <SpendingDonut
            label={spendingDonutLabel}
            slices={spendingDonutSlices}
            centerValue="₴900"
            centerLabel={spendingDonutCenterLabel}
            size={150}
            thickness={28}
            legend
            onSelect={fn()}
          />
          <SpendingBars
            label={spendingBarsLabel}
            points={spendingBarsPoints}
            series={spendingBarsSeries}
            activeIndex={2}
            formatValue={(value) => `₴${value}`}
            height={120}
          />
          <SplitCard title={args.title} total={args.total} members={args.members} highlightId={args.highlightId} />
          <GroupSplitCard
            groups={groupSplitCardGroups}
          />
          <MemberCard
            name="Olena"
            index={0}
            meta="Full access · 1 private account"
            ownerLabel={memberCardOwnerLabel}
            figures={memberCardFigures}
            onPress={fn()}
          />
          <Figures items={figuresItems} framed />
          <InsightCard title={insightCardTitle} body={insightCardBody} icon={insightCardIcon} />
        </Stack>
      );
    },
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      await expect(canvas.getByRole("button", { name: "Next" })).toHaveAttribute("aria-disabled", "true");
      await userEvent.click(canvas.getByRole("button", { name: "Next month" }));
    },
};
