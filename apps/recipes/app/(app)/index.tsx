import { useMembers } from "@fm/api";
import { useMealPlan, useRecipeCategories, useRecipes, useTotalIngredients } from "@fm/api/recipes";
import { useAuth } from "@fm/auth";
import { useRouter } from "expo-router";
import { Box, Button, Display, Inline, Screen, ScrollArea, ScrollBody, Stack, Text } from "@fm/ui";
import { CategoryCard, LinkCard, ProfileButton, RecipeCard, SearchLauncher, WeekPlanCard } from "@fm/ui/recipes";

import { useI18n } from "../../components/i18n/index.tsx";
import { formatDuration } from "../../components/organic/format.ts";
import { weekRange } from "../../components/organic/week.ts";

export default function HomeScreen() {
  const router = useRouter();
  const { t, format } = useI18n();
  const all = useRecipes();
  const { claims } = useAuth();
  const members = useMembers(claims?.familyId ?? "");
  const me = members.data?.members?.find((m) => m.userId === claims?.userId);
  const myName = me?.displayName || me?.email || claims?.email || "";
  const categories = useRecipeCategories();
  const { from, to } = weekRange(new Date());
  const plan = useMealPlan(from, to);
  const totals = useTotalIngredients(from, to);

  const recipes = all.data ?? [];
  const topRated = [...recipes].sort((a, b) => b.rating - a.rating).slice(0, 6);
  const planned = new Set((plan.data ?? []).map((e) => e.recipeId)).size;

  return (
    <Screen>
      <ScrollBody>
        <Inline justify="between" align="start" gap="md">
          <Stack grow gap="xs">
            <Text variant="kicker" tone="muted">{format.weekdayDate(Date.now())}</Text>
            <Display size={33}>{t("home.title")}</Display>
          </Stack>
          <ProfileButton name={myName} label={t("home.yourProfile")} onPress={() => router.push("/(app)/settings")} />
        </Inline>

        <SearchLauncher
          label={recipes.length > 0 ? t("home.searchRecipesCount", { count: recipes.length }) : t("home.searchRecipes")}
          onPress={() => router.push("/(app)/search")}
        />

        {categories.data && categories.data.length > 0 && (
          <Inline wrap gap="md">
            {categories.data.map((category, index) => (
              <CategoryCard
                key={category.id}
                name={category.name}
                index={index}
                count={t("plurals.recipesCount", { count: recipes.filter((r) => r.categoryId === category.id).length })}
                onPress={() => router.push(`/(app)/recipes?categoryId=${category.id}`)}
              />
            ))}
          </Inline>
        )}

        {topRated.length > 0 && (
          <Stack gap="sm">
            <Inline justify="between" align="center" wrap gap="xs">
              <Display size={21}>{t("home.topRated")}</Display>
              <Button tone="link" title={t("home.seeAll")} onPress={() => router.push("/(app)/recipes")} />
            </Inline>
            <ScrollArea horizontal>
              <Box paddingY="xs">
                <Inline gap="md" align="stretch">
                  {topRated.map((recipe, index) => (
                    <RecipeCard
                      key={recipe.id}
                      title={recipe.title}
                      imageUrl={recipe.imageUrl}
                      tintKey={recipe.categoryId}
                      index={index}
                      meta={formatDuration(recipe.prepSeconds + recipe.cookSeconds, t)}
                      rating={recipe.rating}
                      onPress={() => router.push(`/(app)/recipe/${recipe.id}`)}
                    />
                  ))}
                </Inline>
              </Box>
            </ScrollArea>
          </Stack>
        )}

        <WeekPlanCard
          title={t("home.thisWeeksPlan")}
          summary={
            planned === 0
              ? t("home.nothingPlannedYet")
              : `${t("plurals.recipesCount", { count: planned })} · ${t("plurals.ingredientsToBuyCount", { count: (totals.data ?? []).length })}`
          }
          onPress={() => router.push("/(app)/meal-plan")}
        />

        <LinkCard testID="home-favorites" title={t("home.keepComingBackTo")} onPress={() => router.push("/(app)/favorites")} />
      </ScrollBody>
    </Screen>
  );
}
