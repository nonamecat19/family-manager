import { useRecipes } from "@fm/api/recipes";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Box, Chip, Inline, RoundButton, Screen, ScrollBody, SearchField, Stack, Text } from "@fm/ui";
import { RecipeRow } from "@fm/ui/recipes";

import { useI18n } from "../../components/i18n/index.tsx";
import { formatDuration } from "../../components/organic/format.ts";

export default function SearchScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (debounced.length < 3) return;
    setRecent((prev) => [debounced, ...prev.filter((r) => r !== debounced)].slice(0, 6));
  }, [debounced]);

  const results = useRecipes({ search: debounced }, { enabled: debounced !== "" });
  const recipes = results.data ?? [];

  return (
    <Screen>
      <ScrollBody>
        <Inline gap="md">
          <RoundButton icon="back" label={t("common.back")} onPress={() => router.back()} />
          <Box grow>
            <SearchField
              label={t("search.placeholder")}
              autoFocus
              value={query}
              onChangeText={setQuery}
              placeholder={t("search.placeholder")}
              returnKeyType="search"
            />
          </Box>
        </Inline>

        {recent.length > 0 && (
          <Stack gap="sm">
            <Text variant="kicker" tone="muted">{t("search.recent")}</Text>
            <Inline wrap gap="sm">
              {recent.map((term) => (
                <Chip key={term} label={term} active={false} onPress={() => setQuery(term)} />
              ))}
            </Inline>
          </Stack>
        )}

        {debounced !== "" && (
          <Stack gap="sm">
            <Text variant="kicker" tone="muted">{results.isPending ? t("search.searching") : t("plurals.resultsCount", { count: recipes.length })}</Text>
            {recipes.map((recipe, index) => (
              <RecipeRow
                key={recipe.id}
                variant="compact"
                title={recipe.title}
                tintKey={recipe.categoryId}
                index={index}
                meta={[t("plurals.servingsCount", { count: recipe.servings }), formatDuration(recipe.prepSeconds + recipe.cookSeconds, t)]}
                onPress={() => router.push(`/(app)/recipe/${recipe.id}`)}
              />
            ))}
            {!results.isPending && recipes.length === 0 && <Text tone="muted">{t("search.noMatches", { query: debounced })}</Text>}
          </Stack>
        )}
      </ScrollBody>
    </Screen>
  );
}
