import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { BasketRow, PlanDay, PlanSummary, RecipePicker } from "./Plan.tsx";

const words = {
  borscht: "Grandma's borscht",
  pancakes: "Buckwheat pancakes",
  dinner: "Dinner",
  breakfast: "Breakfast",
  remove: "Grandma's borscht, Dinner: remove from Mon",
  nothing: "Nothing planned",
  addAnother: "Add another",
  plan: "Add another: plan a meal for Mon 8",
  planTue: "Nothing planned: plan a meal for Tue 9",
  meta: "1 h 20 min · 4.0 ★",
  batches: "Batches of Grandma's borscht",
  summary: "2 recipes · 3 batches",
  total: "2 h total",
  list: "Shopping list · 12 items",
  empty: "No recipes yet.",
};

const meta = {
  title: "Recipes/Plan",
  component: PlanDay,
  subcomponents: { BasketRow, PlanSummary, RecipePicker },
  args: {
    name: "Mon",
    num: 8,
    today: true,
    meals: [{ id: "m1", title: words.borscht, slot: words.dinner, tintKey: "soups", label: words.remove }],
    onMeal: fn(),
    addTitle: words.addAnother,
    addLabel: words.plan,
    onAdd: fn(),
    mealTestID: "plan-entry",
    addTestID: "plan-day-2026-12-08",
    testID: "day",
  },
} satisfies Meta<typeof PlanDay>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Week: Story = {
  render: function Render(args) {
    const [batches, setBatches] = useState(2);
    return (
      <Stack gap="md">
        <BasketRow
          title={words.borscht}
          meta={words.meta}
          tintKey="soups"
          index={0}
          batches={batches}
          onChangeBatches={setBatches}
          batchesLabel={words.batches}
          testID="basket-row"
        />
        <PlanSummary summary={words.summary} total={words.total} action={words.list} onAction={fn()} testID="summary" />
        <PlanDay {...args} />
        <PlanDay name="Tue" num={9} today={false} meals={[]} onMeal={fn()} addTitle={words.nothing} addLabel={words.planTue} onAdd={fn()} />
        <RecipePicker
          recipes={[
            { id: "r1", title: words.borscht, tintKey: "soups" },
            { id: "r2", title: words.pancakes, tintKey: "breakfast" },
          ]}
          onPick={fn()}
          empty={words.empty}
          itemTestID="plan-recipe"
          testID="picker"
        />
      </Stack>
    );
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: words.remove }));
    await expect(args.onMeal).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByTestId("plan-day-2026-12-08"));
    await expect(args.onAdd).toHaveBeenCalledOnce();
  },
};

export const EmptyPicker: Story = {
  args: { meals: [], today: false, addTitle: words.nothing, addLabel: "Nothing planned: plan a meal for Mon 8" },
  render: (args) => (
    <Stack gap="md">
      <PlanDay {...args} />
      <RecipePicker recipes={[]} onPick={fn()} empty={words.empty} />
    </Stack>
  ),
};
