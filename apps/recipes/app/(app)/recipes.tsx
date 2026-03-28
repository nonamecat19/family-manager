import { useRecipeCategories, useRecipePages, useRecipeSubcategories } from "@fm/api/recipes";
import type { Recipe } from "@fm/sdk/recipes/v1/recipes_pb";
import { RecipeSort } from "@fm/sdk/recipes/v1/recipes_pb";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { FlatList, Image, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Icon, initialOf, organic, tintFor, Avatar, Chip, Display, Kicker, PrimaryButton, RatingMark, Screen, Sheet } from "@fm/ui";

import { useI18n, type TranslationKey } from "../../components/i18n/index.tsx";
import { formatDuration } from "../../components/organic/format.ts";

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
      <FlatList
        data={recipes}
        keyExtractor={(r) => r.id}
        showsVerticalScrollIndicator={false}
        contentContainerClassName="gap-2.5 px-5.5 pb-25"
        refreshing={list.isRefetching}
        onRefresh={() => void list.refetch()}
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
        }}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={
          <View className="-mx-5.5 pb-3">
            <View className="flex-row items-center justify-between gap-3 px-5.5 pt-sm">
              <View className="flex-1">
                <Display size={28}>{category?.name ?? t("recipesList.allRecipes")}</Display>
                <Text className="mt-xs font-fig-bold text-13 text-neutral-600">
                  {list.isPending ? t("common.loadingEllipsis") : t("plurals.recipesCount", { count: recipes.length })}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                testID="recipes-filter"
                accessibilityLabel={t("recipesList.filter")}
                onPress={() => setFilterOpen(true)}
                className="flex-none flex-row items-center gap-sm rounded-full bg-accent px-4.25 py-2.75"
              >
                <Icon name="filter" size={16} color={organic.accentFg} />
                <Text className="font-fig-bold text-14 text-white">
                  {activeFilters > 0 ? t("recipesList.filterCount", { count: activeFilters }) : t("recipesList.filter")}
                </Text>
              </Pressable>
            </View>

            {subcategories.data && subcategories.data.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerClassName="gap-sm px-5.5 pb-xs pt-lg"
              >
                <Chip
                  label={t("common.all")}
                  active={subcategoryId === ""}
                  onPress={() => setSubcategoryId("")}
                  tone="accent2"
                />
                {subcategories.data.map((sub) => (
                  <Chip
                    key={sub.id}
                    label={sub.name}
                    active={subcategoryId === sub.id}
                    onPress={() => setSubcategoryId(subcategoryId === sub.id ? "" : sub.id)}
                    tone="accent2"
                  />
                ))}
              </ScrollView>
            )}

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerClassName="flex-row items-center gap-2.25 px-5.5 pb-xs pt-3.5"
            >
              <Text className="font-fig-bold text-13 text-neutral-600">{t("recipesList.sort")}</Text>
              {SORTS.map((option) => {
                const active = option.value === sort;
                const label = t(option.labelKey);
                return (
                  <Pressable
                    key={option.labelKey}
                    accessibilityRole="button"
                    accessibilityLabel={t("recipesList.sortBy", { label })}
                    accessibilityState={{ selected: active }}
                    onPress={() => setSort(option.value)}
                    className={`rounded-full px-3.25 py-1.5 ${active ? "bg-accent-200" : ""}`}
                  >
                    <Text
                      className={`font-fig-bold text-13 ${active ? "text-accent-800" : "text-neutral-600"}`}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        }
        renderItem={({ item, index }) => (
          <RecipeRow
            recipe={item}
            index={index}
            onPress={() => router.push(`/(app)/recipe/${item.id}`)}
          />
        )}
        ListFooterComponent={list.isFetchingNextPage ? (
          <Text className="py-4 text-center font-fig text-14 text-neutral-600">
            {t("common.loadingEllipsis")}
          </Text>
        ) : undefined}
        ListEmptyComponent={
          list.isPending ? undefined : (
            <View className="gap-sm pt-10">
              <Display size={20}>{t("recipesList.nothingHereYet")}</Display>
              <Text className="font-fig text-15 text-neutral-600">
                {activeFilters > 0
                  ? t("recipesList.noneMatchFilters")
                  : t("recipesList.addFirstWithButton")}
              </Text>
            </View>
          )
        }
      />

      <Pressable
        accessibilityRole="button"
        testID="recipes-add"
        accessibilityLabel={t("recipesList.addRecipe")}
        onPress={() => router.push("/(app)/recipe-edit/new")}
        className="absolute bottom-[24px] right-[22px] h-[58px] w-[58px] items-center justify-center rounded-full bg-accent shadow-fab"
      >
        <Icon name="plus" size={26} color={organic.accentFg} />
      </Pressable>

      <Sheet visible={filterOpen} onClose={() => setFilterOpen(false)} title={t("recipesList.filterSheetTitle")}>
        <Kicker className="mb-2.5">{t("recipesList.category")}</Kicker>
        <View className="mb-5 flex-row flex-wrap gap-sm">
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
        </View>

        <Kicker className="mb-2.5">{t("recipesList.maxTime")}</Kicker>
        <View className="mb-5 flex-row flex-wrap gap-sm">
          {TIME_PRESETS.map((preset) => (
            <Chip
              key={preset.labelKey}
              label={t(preset.labelKey)}
              active={preset.seconds === maxTotalSeconds}
              onPress={() => setMaxTotalSeconds(preset.seconds)}
              tone="accent2"
            />
          ))}
        </View>

        <Kicker className="mb-2.5">{t("recipesList.minimumRating")}</Kicker>
        <View className="mb-5 flex-row flex-wrap gap-sm">
          {RATING_PRESETS.map((preset) => (
            <Chip
              key={preset.labelKey}
              label={t(preset.labelKey)}
              active={preset.value === minRating}
              onPress={() => setMinRating(preset.value)}
              tone="accent2"
            />
          ))}
          <Chip
            label={t("recipesList.favourites")}
            active={favoriteOnly}
            onPress={() => setFavoriteOnly(!favoriteOnly)}
            tone="accent2"
          />
        </View>

        <Kicker className="mb-2.5">{t("recipesList.whatCanICookWith")}</Kicker>
        <TextInput
          testID="filter-ingredient"
          accessibilityLabel={t("recipesList.ingredient")}
          value={ingredient}
          onChangeText={setIngredient}
          placeholder={t("recipesList.ingredientPlaceholder")}
          placeholderTextColor={organic.neutral[500]}
          className="mb-xl rounded-full border border-neutral-300 bg-neutral-100 px-lg py-2.75 font-fig text-14 text-fg"
        />

        <View className="flex-row gap-2.5">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("recipesList.resetFilters")}
            onPress={resetFilters}
            className="flex-none rounded-full border-2 border-neutral-400 px-xl py-3.25"
          >
            <Text className="font-fig-x text-15 text-neutral-700">{t("recipesList.reset")}</Text>
          </Pressable>
          <PrimaryButton
            title={t("recipesList.showRecipes", { count: recipes.length })}
            onPress={() => setFilterOpen(false)}
            className="flex-1"
          />
        </View>
      </Sheet>
    </Screen>
  );
}

function RecipeRow({
  recipe,
  index,
  onPress,
}: {
  recipe: Recipe;
  index: number;
  onPress: () => void;
}) {
  const { t } = useI18n();
  const tint = tintFor(recipe.categoryId, index);
  const time = formatDuration(recipe.prepSeconds + recipe.cookSeconds, t);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={recipe.title}
      onPress={onPress}
      className="flex-row items-center gap-3.5 rounded-2xl bg-neutral-100 py-3 pl-3 pr-lg shadow-card"
    >
      {recipe.imageUrl !== "" ? (
        <Image
          source={{ uri: recipe.imageUrl }}
          className="h-[62px] w-[62px] flex-none rounded-full"
          style={{ backgroundColor: tint.bg }}
          resizeMode="contain"
        />
      ) : (
        <Avatar initial={initialOf(recipe.title)} tint={tint} size={62} />
      )}
      <View className="min-w-0 flex-1">
        <Text className="font-cap text-16 leading-[18px] text-fg" numberOfLines={2}>
          {recipe.title}
        </Text>
        <View className="mt-1.5 flex-row items-center gap-1.75">
          <Text className="font-fig-bold text-12.5 text-neutral-700">
            {t("plurals.servingsCount", { count: recipe.servings })}
          </Text>
          {time !== "" && <Text className="font-fig-bold text-12.5 text-neutral-700">{time}</Text>}
        </View>
      </View>
      <RatingMark rating={recipe.rating} />
    </Pressable>
  );
}
