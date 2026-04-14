import { useFavoriteRecipes } from "@fm/api/recipes";
import { useRouter } from "expo-router";
import { Inline, Screen, ScreenHeader, ScrollBody, Text } from "@fm/ui";
import { RecipeCard } from "@fm/ui/recipes";

import { useI18n } from "../../components/i18n/index.tsx";
import { formatDuration, metaLine } from "../../components/organic/format.ts";

export default function FavoritesScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const favorites = useFavoriteRecipes();
  const recipes = favorites.data ?? [];

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("favorites.title")} onBack={() => router.back()} backLabel={t("common.back")} />

        <Inline wrap gap="md">
          {recipes.map((recipe, index) => (
            <RecipeCard
              key={recipe.id}
              title={recipe.title}
              imageUrl={recipe.imageUrl}
              tintKey={recipe.categoryId}
              index={index}
              width="fill"
              meta={metaLine([
                formatDuration(recipe.prepSeconds + recipe.cookSeconds, t),
                recipe.rating > 0 ? `${recipe.rating}.0 ★` : undefined,
              ])}
              onPress={() => router.push(`/(app)/recipe/${recipe.id}`)}
            />
          ))}
        </Inline>

        {!favorites.isPending && recipes.length === 0 && <Text tone="muted">{t("favorites.empty")}</Text>}
      </ScrollBody>
    </Screen>
  );
}
