import { useRecipeCategories, useRecipePages, useRecipeSubcategories } from "@fm/api/recipes";
import { RecipeSort } from "@fm/sdk/recipes/v1/recipes_pb";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  Box,
  Chip,
  Display,
  Fab,
  Inline,
  List,
  OutlineButton,
  PrimaryButton,
  Screen,
  ScrollArea,
  Sheet,
  Spacer,
  Stack,
  Text,
  TextField,
} from "@fm/ui";
import { FilterButton, RecipeRow, SortBar } from "@fm/ui/recipes";

import { useI18n, type TranslationKey } from "../../components/i18n/index.tsx";
import { formatDuration, recipeCountLabel, showRecipesLabel } from "../../components/organic/format.ts";

const SORTS: { labelKey: TranslationKey; value: RecipeSort }[] = [
  { labelKey: "recipesList.sortRating", value: RecipeSort.RATING },
  { labelKey: "recipesList.sortTime", value: RecipeSort.TIME },
  { labelKey: "recipesList.sortTitle", value: RecipeSort.TITLE },
  { labelKey: "recipesList.sortNewest", value: RecipeSort.UNSPECIFIED },
];

const TIME_PRESETS: { labelKey: TranslationKey; seconds: number }[] = [
  { labelKey: "recipesList.timeAny", seconds: 0 },
  { labelKey: "recipesList.time20", seconds: 1200 },
  { labelKey: "recipesList.time45", seconds: 2700 },
  { labelKey: "recipesList.time90", seconds: 5400 },
];

const RATING_PRESETS: { labelKey: TranslationKey; value: number }[] = [
  { labelKey: "recipesList.ratingAny", value: 0 },
  { labelKey: "recipesList.rating3", value: 3 },
  { labelKey: "recipesList.rating4", value: 4 },
  { labelKey: "recipesList.rating5", value: 5 },
];

export default function RecipeListScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const params = useLocalSearchParams<{ categoryId?: string }>();

  const linkedCategoryId = params.categoryId ?? "";
  const [categoryId, setCategoryId] = useState(linkedCategoryId);
  const [subcategoryId, setSubcategoryId] = useState("");
  const [lastLinked, setLastLinked] = useState(linkedCategoryId);
  const [sort, setSort] = useState<RecipeSort>(RecipeSort.RATING);
  const [minRating, setMinRating] = useState(0);
  const [maxTotalSeconds, setMaxTotalSeconds] = useState(0);
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [ingredient, setIngredient] = useState("");
  const [debouncedIngredient, setDebouncedIngredient] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);

  if (linkedCategoryId !== lastLinked) {
    setLastLinked(linkedCategoryId);
    setCategoryId(linkedCategoryId);
    setSubcategoryId("");
  }

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedIngredient(ingredient.trim()), 300);
    return () => clearTimeout(timer);
  }, [ingredient]);

  const categories = useRecipeCategories();
  const subcategories = useRecipeSubcategories(categoryId);
  const list = useRecipePages({
    categoryId: categoryId || undefined,
    subcategoryId: subcategoryId || undefined,
    sort,
    minRating: minRating > 0 ? minRating : undefined,
    maxTotalSeconds: maxTotalSeconds > 0 ? maxTotalSeconds : undefined,
    favoriteOnly: favoriteOnly || undefined,
    ingredient: debouncedIngredient || undefined,
  });

  const category = categories.data?.find((c) => c.id === categoryId);
  const recipes = list.data?.pages.flatMap((page) => page.recipes) ?? [];
  const activeFilters = [minRating > 0, maxTotalSeconds > 0, favoriteOnly, debouncedIngredient !== ""].filter(
    Boolean,
  ).length;

  function resetFilters() {
    setMinRating(0);
    setMaxTotalSeconds(0);
    setFavoriteOnly(false);
    setIngredient("");
    setDebouncedIngredient("");
  }

  return (
    <Screen>
      <List
        items={recipes}
        keyOf={(r) => r.id}
        padding="lg"
        gap="sm"
        refreshing={list.isRefetching}
        onRefresh={() => void list.refetch()}
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
        }}
        loadingMore={list.isFetchingNextPage}
        header={
          <Stack gap="md" paddingY="xs">
            <Inline justify="between" gap="md">
              <Stack grow gap="xs">
                <Display size={28}>{category?.name ?? t("recipesList.allRecipes")}</Display>
                <Text variant="note" tone="muted">
                  {list.isPending ? t("common.loadingEllipsis") : recipeCountLabel(t, recipes.length, list.hasNextPage)}
                </Text>
              </Stack>
              <FilterButton
                testID="recipes-filter"
                title={activeFilters > 0 ? t("recipesList.filterCount", { count: activeFilters }) : t("recipesList.filter")}
                onPress={() => setFilterOpen(true)}
              />
            </Inline>

            {subcategories.data && subcategories.data.length > 0 && (
              <ScrollArea horizontal>
                <Inline gap="sm">
                  <Chip label={t("common.all")} active={subcategoryId === ""} onPress={() => setSubcategoryId("")} tone="accent2" />
                  {subcategories.data.map((sub) => (
                    <Chip
                      key={sub.id}
                      label={sub.name}
                      active={subcategoryId === sub.id}
                      onPress={() => setSubcategoryId(subcategoryId === sub.id ? "" : sub.id)}
                      tone="accent2"
                    />
                  ))}
                </Inline>
              </ScrollArea>
            )}

            <ScrollArea horizontal>
              <SortBar
                title={t("recipesList.sort")}
                value={sort}
                onChange={setSort}
                options={SORTS.map((option) => {
                  const label = t(option.labelKey);
                  return { value: option.value, label, a11yLabel: t("recipesList.sortBy", { label }) };
                })}
              />
            </ScrollArea>
          </Stack>
        }
        renderItem={(item, index) => (
          <RecipeRow
            title={item.title}
            imageUrl={item.imageUrl}
            tintKey={item.categoryId}
            index={index}
            meta={[t("plurals.servingsCount", { count: item.servings }), formatDuration(item.prepSeconds + item.cookSeconds, t)]}
            rating={item.rating}
            onPress={() => router.push(`/(app)/recipe/${item.id}`)}
          />
        )}
        footer={
          <Stack>
            <Spacer size="2xl" />
            <Spacer size="2xl" />
          </Stack>
        }
        empty={
          list.isPending ? undefined : (
            <Stack gap="sm" paddingY="xl">
              <Display size={20}>{t("recipesList.nothingHereYet")}</Display>
              <Text tone="muted">
                {activeFilters > 0 ? t("recipesList.noneMatchFilters") : t("recipesList.addFirstWithButton")}
              </Text>
            </Stack>
          )
        }
      />

      <Fab testID="recipes-add" label={t("recipesList.addRecipe")} onPress={() => router.push("/(app)/recipe-edit/new")} />

      <Sheet visible={filterOpen} onClose={() => setFilterOpen(false)} title={t("recipesList.filterSheetTitle")}>
        <Stack gap="xl">
          <Stack gap="sm">
            <Text variant="kicker" tone="muted">{t("recipesList.category")}</Text>
            <Inline wrap gap="sm">
              <Chip
                label={t("common.all")}
                active={categoryId === ""}
                onPress={() => {
                  setCategoryId("");
                  setSubcategoryId("");
                }}
              />
              {(categories.data ?? []).map((c) => (
                <Chip
                  key={c.id}
                  label={c.name}
                  active={categoryId === c.id}
                  onPress={() => {
                    setCategoryId(c.id);
                    setSubcategoryId("");
                  }}
                />
              ))}
            </Inline>
          </Stack>

          <Stack gap="sm">
            <Text variant="kicker" tone="muted">{t("recipesList.maxTime")}</Text>
            <Inline wrap gap="sm">
              {TIME_PRESETS.map((preset) => (
                <Chip
                  key={preset.labelKey}
                  label={t(preset.labelKey)}
                  active={preset.seconds === maxTotalSeconds}
                  onPress={() => setMaxTotalSeconds(preset.seconds)}
                  tone="accent2"
                />
              ))}
            </Inline>
          </Stack>

          <Stack gap="sm">
            <Text variant="kicker" tone="muted">{t("recipesList.minimumRating")}</Text>
            <Inline wrap gap="sm">
              {RATING_PRESETS.map((preset) => (
                <Chip
                  key={preset.labelKey}
                  label={t(preset.labelKey)}
                  active={preset.value === minRating}
                  onPress={() => setMinRating(preset.value)}
                  tone="accent2"
                />
              ))}
              <Chip label={t("recipesList.favourites")} active={favoriteOnly} onPress={() => setFavoriteOnly(!favoriteOnly)} tone="accent2" />
            </Inline>
          </Stack>

          <Stack gap="sm">
            <Text variant="kicker" tone="muted">{t("recipesList.whatCanICookWith")}</Text>
            <TextField
              testID="filter-ingredient"
              accessibilityLabel={t("recipesList.ingredient")}
              value={ingredient}
              onChangeText={setIngredient}
              placeholder={t("recipesList.ingredientPlaceholder")}
            />
          </Stack>

          <Inline gap="sm">
            <OutlineButton title={t("recipesList.reset")} onPress={resetFilters} />
            <Box grow>
              <PrimaryButton title={showRecipesLabel(t, recipes.length, list.hasNextPage)} onPress={() => setFilterOpen(false)} />
            </Box>
          </Inline>
        </Stack>
      </Sheet>
    </Screen>
  );
}
