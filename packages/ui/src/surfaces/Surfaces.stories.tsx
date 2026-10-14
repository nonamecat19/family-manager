import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { Text } from "../text/Text.tsx";
import { NutritionStrip } from "./deprecated.tsx";
import { NutritionFacts } from "./Nutrition.tsx";
import { Panel } from "./Panel.tsx";
import { RatingMark, StarPicker } from "./Rating.tsx";
import { Tag } from "./Tag.tsx";

const words = {
  breakfast: "Breakfast",
  vegetarian: "Vegetarian",
  panel: "Leftovers keep for two days in the fridge.",
};

const meta = {
  title: "Surfaces/Surfaces",
  component: NutritionFacts,
  subcomponents: { Panel, NutritionStrip, Tag, RatingMark, StarPicker },
  args: { kcal: 412, proteinG: 18.5, fatG: 12, carbsG: 54, testID: "nutrition" },
} satisfies Meta<typeof NutritionFacts>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Nutrition: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText("412 kcal")).toBeInTheDocument();
    await expect(canvas.getByLabelText("18.5 g protein")).toBeInTheDocument();
  },
};

export const NoNutrition: Story = {
  args: { kcal: 0, proteinG: 0, fatG: 0, carbsG: 0 },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId("nutrition")).toBeNull();
  },
};

export const TagsAndRating: Story = {
  render: function Render() {
    const [rating, setRating] = useState(3);
    return (
      <Stack gap="md">
        <Stack direction="row" gap="sm">
          <Tag label={words.breakfast} testID="tag-accent" />
          <Tag label={words.vegetarian} tone="accent2" />
        </Stack>
        <RatingMark rating={4.5} size={15} testID="rating" />
        <RatingMark rating={0} />
        <StarPicker rating={rating} onChange={setRating} size={26} testID="stars" />
      </Stack>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("rating")).toHaveAccessibleName("Rated 4.5 out of 5");
    const four = canvas.getByRole("button", { name: "4 stars" });
    await expect(canvas.getByRole("button", { name: "3 stars" })).toHaveAttribute("aria-pressed", "true");
    await expect(four).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(four);
    await expect(four).toHaveAttribute("aria-pressed", "true");
  },
};

export const PanelAndDeprecatedStrip: Story = {
  render: (args) => (
    <Stack gap="md">
      <Panel padding="lg" direction="column" testID="panel">
        <Text variant="small">{words.panel}</Text>
      </Panel>
      <NutritionStrip className="mt-3.5" kcal={args.kcal} proteinG={args.proteinG} fatG={args.fatG} carbsG={args.carbsG} />
    </Stack>
  ),
  args: { kcal: 230, proteinG: 4, fatG: 9.5, carbsG: 31 },
};
