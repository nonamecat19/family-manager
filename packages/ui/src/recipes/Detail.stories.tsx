import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { IngredientList, MarginNote, RecipeHero, RecipeSummary, StepList } from "./Detail.tsx";

const words = {
  title: "Grandma's borscht",
  back: "Back",
  edit: "Edit recipe",
  add: "Add to favourites",
  soups: "Soups",
  winter: "Winter",
  time: "1 h 20 min",
  rating: "4.0 · ♥ 2",
  description: "Beetroot, cabbage and a spoon of sour cream on top.",
  beets: "Beetroot",
  cabbage: "Cabbage",
  noIngredients: "No ingredients yet.",
  noSteps: "No steps yet.",
  step1: "Grate the beetroot and fry it with the onion.",
  step2: "Add the stock and the cabbage and simmer.",
  minutes: "40 min",
  cook: "The cook",
  note: "Use the stock from Sunday's chicken.",
};

const meta = {
  title: "Recipes/Detail",
  component: RecipeHero,
  subcomponents: { RecipeSummary, IngredientList, StepList, MarginNote },
  args: {
    title: words.title,
    imageUrl: "",
    tintKey: "soups",
    backLabel: words.back,
    onBack: fn(),
    editLabel: words.edit,
    onEdit: fn(),
    favorite: false,
    favoriteLabel: words.add,
    onFavorite: fn(),
    backTestID: "recipe-back",
    favoriteTestID: "favorite-add",
    testID: "hero",
  },
} satisfies Meta<typeof RecipeHero>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Recipe: Story = {
  render: (args) => (
    <Stack gap="lg">
      <RecipeHero {...args} />
      <RecipeSummary
        title={words.title}
        tags={[{ label: words.soups }, { label: words.winter, tone: "accent2" }]}
        time={words.time}
        rating={words.rating}
        description={words.description}
        nutrition={{ kcal: 320, proteinG: 12, fatG: 9.5, carbsG: 41 }}
        testID="summary"
      />
      <IngredientList
        items={[
          { name: words.beets, amount: "400 g" },
          { name: words.cabbage, amount: "0.5" },
        ]}
        empty={words.noIngredients}
        testID="ingredients"
      />
      <StepList
        steps={[
          { position: 1, instruction: words.step1 },
          { position: 2, instruction: words.step2, duration: words.minutes },
        ]}
        empty={words.noSteps}
        testID="steps"
      />
      <MarginNote kicker={words.cook} body={words.note} testID="note" />
    </Stack>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: words.add }));
    await expect(args.onFavorite).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByTestId("recipe-back"));
    await expect(args.onBack).toHaveBeenCalledOnce();
    await expect(canvas.getByRole("heading", { name: words.title })).toBeInTheDocument();
  },
};

export const Empty: Story = {
  args: { favorite: true, favoriteTestID: "favorite-remove" },
  render: (args) => (
    <Stack gap="lg">
      <RecipeHero {...args} />
      <RecipeSummary title={words.title} rating="—" />
      <IngredientList items={[]} empty={words.noIngredients} />
      <StepList steps={[]} empty={words.noSteps} />
    </Stack>
  ),
};
