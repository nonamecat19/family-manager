import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { RecipeHero } from "./Detail.tsx";
import { PhotoPicker } from "./Editors.tsx";
import { FilterButton, LinkCard, ProfileButton, SearchLauncher, SortBar, WeekPlanCard } from "./Browse.tsx";
import { CategoryCard, RecipeCard, RecipeRow } from "./RecipeCard.tsx";

const words = {
  borscht: "Grandma's borscht",
  pancakes: "Buckwheat pancakes",
  breakfast: "Breakfast",
  dinner: "Dinner",
  four: "4 recipes",
  two: "2 recipes",
  time: "1 h 20 min",
  servings: "4 servings",
  quick: "25 min",
  search: "Search recipes",
  searchCount: "Search 12 recipes",
  profile: "Your profile",
  filter: "Filter",
  filterCount: "Filter · 2",
  sort: "Sort",
  rating: "Rating",
  time2: "Time",
  title: "Title",
  week: "This week's plan",
  weekSummary: "3 recipes · 14 ingredients to buy",
  favourites: "The ones you keep coming back to",
  back: "Back",
  edit: "Edit recipe",
  addFavourite: "Add to favourites",
  photo: "Change the photo",
  photoHint: "A picture helps everyone find it in the list.",
};

const meta = {
  title: "Recipes/Browse",
  component: RecipeCard,
  subcomponents: { RecipeRow, CategoryCard, SearchLauncher, ProfileButton, FilterButton, SortBar, WeekPlanCard, LinkCard },
  args: {
    title: words.borscht,
    tintKey: "soups",
    index: 0,
    meta: words.time,
    rating: 4,
    width: "fixed",
    imageUrl: "",
    onPress: fn(),
    testID: "recipe-card",
  },
} satisfies Meta<typeof RecipeCard>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Cards: Story = {
  render: function Render(args) {
    const [sort, setSort] = useState<"rating" | "time" | "title">("rating");
    return (
      <Stack gap="lg">
        <Stack direction="row" gap="md" align="center">
          <Stack grow>
            <SearchLauncher label={words.searchCount} onPress={fn()} testID="search" />
          </Stack>
          <ProfileButton name="Olena" label={words.profile} onPress={fn()} testID="profile" />
        </Stack>
        <Stack direction="row" gap="md" wrap>
          <CategoryCard name={words.breakfast} count={words.four} index={0} onPress={fn()} testID="category" />
          <CategoryCard name={words.dinner} count={words.two} index={1} onPress={fn()} />
        </Stack>
        <Stack direction="row" gap="md">
          <RecipeCard {...args} />
          <RecipeCard title={words.pancakes} tintKey="breakfast" meta={words.quick} width="fixed" onPress={fn()} />
        </Stack>
        <WeekPlanCard title={words.week} summary={words.weekSummary} onPress={fn()} testID="week" />
        <LinkCard title={words.favourites} onPress={fn()} testID="favourites" />
        <Stack direction="row" justify="between" align="center">
          <SortBar
            title={words.sort}
            value={sort}
            onChange={setSort}
            options={[
              { value: "rating", label: words.rating, a11yLabel: `${words.sort}: ${words.rating}` },
              { value: "time", label: words.time2, a11yLabel: `${words.sort}: ${words.time2}` },
              { value: "title", label: words.title, a11yLabel: `${words.sort}: ${words.title}` },
            ]}
            testID="sort"
          />
          <FilterButton title={words.filterCount} onPress={fn()} testID="filter" />
        </Stack>
        <RecipeRow title={words.borscht} tintKey="soups" index={0} meta={[words.servings, words.time]} rating={4} variant="list" onPress={fn()} testID="row" />
        <RecipeRow title={words.pancakes} imageUrl="" tintKey="breakfast" meta={[words.servings, words.quick]} variant="compact" onPress={fn()} />
      </Stack>
    );
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId("recipe-card"));
    await expect(args.onPress).toHaveBeenCalledOnce();
    const time = canvas.getByRole("button", { name: `${words.sort}: ${words.time2}` });
    await expect(time).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(time);
    await expect(time).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.getByTestId("filter")).toHaveAccessibleName(words.filterCount);
  },
};

export const FillWidth: Story = {
  args: { width: "fill", rating: 0, meta: words.quick },
  render: (args) => (
    <Stack direction="row" gap="md" wrap>
      <RecipeCard {...args} />
      <RecipeCard title={words.pancakes} tintKey="breakfast" width="fill" onPress={fn()} />
    </Stack>
  ),
};

const PHOTO =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

export const Photos: Story = {
  args: { imageUrl: PHOTO },
  render: (args) => (
    <Stack gap="lg">
      <RecipeHero
        title={words.borscht}
        imageUrl={PHOTO}
        backLabel={words.back}
        onBack={fn()}
        editLabel={words.edit}
        onEdit={fn()}
        favorite={false}
        favoriteLabel={words.addFavourite}
        onFavorite={fn()}
      />
      <Stack direction="row" gap="md">
        <RecipeCard {...args} />
      </Stack>
      <RecipeRow title={words.pancakes} imageUrl={PHOTO} tintKey="breakfast" meta={[words.servings]} onPress={fn()} />
      <PhotoPicker imageUrl={PHOTO} label={words.photo} hint={words.photoHint} onPress={fn()} />
    </Stack>
  ),
};
