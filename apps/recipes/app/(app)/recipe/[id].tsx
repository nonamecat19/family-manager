import { toDisplayError } from "@fm/api";
import {
  useAddComment,
  useComments,
  useDeleteRecipe,
  useRateRecipe,
  useRecipe,
  useRecipeCategories,
  useRecipeSubcategories,
  useToggleFavorite,
} from "@fm/api/recipes";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import {
  Box,
  DangerLink,
  ErrorState,
  Inline,
  KeyboardArea,
  Loading,
  OutlineButton,
  Panel,
  PrimaryButton,
  Screen,
  ScrollArea,
  SegTabs,
  Stack,
  Stepper,
  Text,
  TextArea,
  showAlert,
} from "@fm/ui";
import { IngredientList, MarginNote, RecipeHero, RecipeSummary, StarPicker, StepList, type RecipeTag } from "@fm/ui/recipes";

import { useI18n } from "../../../components/i18n/index.tsx";
import { formatDuration } from "../../../components/organic/format.ts";
import { scaleAmount } from "../../../components/organic/scale.ts";
import { useBasket } from "../../../providers/basket.tsx";

const TABS = ["Ingredients", "Steps", "Notes"] as const;
type Tab = (typeof TABS)[number];

export default function RecipeDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { t, format } = useI18n();
  const recipe = useRecipe(id);
  const comments = useComments(id);
  const categories = useRecipeCategories();
  const subcategories = useRecipeSubcategories(recipe.data?.categoryId ?? "");
  const addComment = useAddComment();
  const toggleFavorite = useToggleFavorite();
  const deleteRecipe = useDeleteRecipe();
  const rateRecipe = useRateRecipe();
  const basket = useBasket();

  const [tab, setTab] = useState<Tab>("Ingredients");
  const [batch, setBatch] = useState(1);
  const [commentBody, setCommentBody] = useState("");

  if (recipe.isPending) {
    return (
      <Screen>
        <Loading label={t("recipeDetail.fetching")} />
      </Screen>
    );
  }
  if (recipe.isError) {
    const shown = toDisplayError(recipe.error, t("common.loadFailed"));
    return (
      <Screen>
        <ErrorState
          title={t("recipeDetail.gotAway")}
          body={shown.message}
          reference={shown.reference ? t("common.errorReference", { ref: shown.reference }) : undefined}
          retryLabel={t("common.tryAgain")}
          onRetry={() => void recipe.refetch()}
        />
      </Screen>
    );
  }

  const r = recipe.data;
  if (!r) return null;

  const totalSeconds = r.prepSeconds + r.cookSeconds;
  const categoryName = categories.data?.find((c) => c.id === r.categoryId)?.name;
  const subcategoryName = subcategories.data?.find((s) => s.id === r.subcategoryId)?.name;
  const inBasket = basket.items.some((i) => i.recipeId === r.id);
  const favorite = r.favoriteCount > 0;
  const tags: RecipeTag[] = [
    ...(categoryName !== undefined ? [{ label: categoryName }] : []),
    ...(subcategoryName !== undefined ? [{ label: subcategoryName, tone: "accent2" as const }] : []),
  ];
  const notes = comments.data ?? [];

  const handleDelete = () => {
    showAlert(t("recipeDetail.deleteRecipeTitle"), t("recipeDetail.deleteRecipeBody"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("common.delete"),
        style: "destructive",
        onPress: () => deleteRecipe.mutate(r.id, { onSuccess: () => router.replace("/(app)") }),
      },
    ]);
  };

  return (
    <Screen edges={["bottom"]}>
      <KeyboardArea>
        <ScrollArea>
          <RecipeHero
            title={r.title}
            imageUrl={r.imageUrl}
            tintKey={r.categoryId}
            backLabel={t("common.back")}
            onBack={() => router.back()}
            backTestID="recipe-back"
            editLabel={t("recipeDetail.editRecipe")}
            onEdit={() => router.push(`/(app)/recipe-edit/${r.id}`)}
            favorite={favorite}
            favoriteLabel={favorite ? t("recipeDetail.removeFromFavourites") : t("recipeDetail.addToFavourites")}
            favoriteTestID={favorite ? "favorite-remove" : "favorite-add"}
            onFavorite={() => toggleFavorite.mutate(r.id)}
          />

          <Stack gap="lg" paddingX="xl" paddingY="xl">
            <RecipeSummary
              title={r.title}
              tags={tags}
              time={totalSeconds > 0 ? formatDuration(totalSeconds, t) : undefined}
              rating={`${r.rating > 0 ? `${r.rating}.0` : t("recipeDetail.unrated")}${favorite ? ` · ♥ ${r.favoriteCount}` : ""}`}
              description={r.description}
              nutrition={{
                kcal: r.nutrition?.kcal ?? 0,
                proteinG: r.nutrition?.proteinG ?? 0,
                fatG: r.nutrition?.fatG ?? 0,
                carbsG: r.nutrition?.carbsG ?? 0,
              }}
            />

            <SegTabs
              options={TABS}
              value={tab}
              onChange={setTab}
              labels={{
                Ingredients: t("recipeDetail.tabIngredients"),
                Steps: t("recipeDetail.tabSteps"),
                Notes: t("recipeDetail.tabNotes"),
              }}
            />

            {tab === "Ingredients" && (
              <Stack gap="sm">
                <Inline justify="between">
                  <Text variant="note" tone="muted">
                    {t("recipeDetail.batches")}
                  </Text>
                  <Stepper value={batch} onChange={setBatch} label={t("recipeDetail.batchesLabel")} max={6} />
                </Inline>
                <IngredientList
                  items={r.ingredients.map((ing) => ({
                    name: ing.name,
                    amount: `${scaleAmount(ing.amount, batch, format.number)} ${ing.unit}`.trim(),
                  }))}
                  empty={t("recipeDetail.noIngredientsYet")}
                />
              </Stack>
            )}

            {tab === "Steps" && (
              <StepList
                steps={r.steps.map((step) => ({
                  position: step.position,
                  instruction: step.instruction,
                  duration: step.durationSeconds > 0 ? formatDuration(step.durationSeconds, t) : undefined,
                }))}
                empty={t("recipeDetail.noStepsYet")}
              />
            )}

            {tab === "Notes" && (
              <Stack gap="md">
                {r.notes !== "" && <MarginNote kicker={t("recipeDetail.theCook")} body={r.notes} />}
                {notes.map((c) => (
                  <MarginNote
                    key={c.id}
                    kicker={c.createdAt ? format.date(Number(c.createdAt.seconds) * 1000) : t("recipeDetail.family")}
                    body={c.body}
                  />
                ))}
                {r.notes === "" && notes.length === 0 && <Text tone="muted">{t("recipeDetail.nothingInTheMargin")}</Text>}

                <Panel padding="lg">
                  <Stack gap="sm">
                    <Text variant="kicker" tone="muted">{t("recipeDetail.addANote")}</Text>
                    <TextArea
                      testID="recipe-comment"
                      accessibilityLabel={t("recipeDetail.addAComment")}
                      value={commentBody}
                      onChangeText={setCommentBody}
                      placeholder={t("recipeDetail.whatDidYouChange")}
                    />
                    <PrimaryButton
                      title={t("recipeDetail.post")}
                      disabled={commentBody.trim() === "" || addComment.isPending}
                      onPress={() =>
                        addComment.mutate({ recipeId: r.id, body: commentBody.trim() }, { onSuccess: () => setCommentBody("") })
                      }
                    />
                  </Stack>
                </Panel>

                <Stack gap="sm">
                  <Text variant="kicker" tone="muted">{t("recipeDetail.yourRating")}</Text>
                  <StarPicker rating={r.rating} onChange={(n) => rateRecipe.mutate({ recipeId: r.id, rating: n })} />
                </Stack>
              </Stack>
            )}

            <Inline gap="sm">
              <Box grow>
                <PrimaryButton
                  testID="recipe-plan"
                  title={inBasket ? t("recipeDetail.inThePlan") : t("recipeDetail.addToPlan")}
                  onPress={() => {
                    basket.add(r.id);
                    router.push("/(app)/meal-plan");
                  }}
                />
              </Box>
              {r.steps.length > 0 && <OutlineButton title={t("recipeDetail.cook")} onPress={() => router.push(`/(app)/cook/${r.id}`)} />}
            </Inline>

            <DangerLink title={t("recipeDetail.deleteRecipe")} onPress={handleDelete} />
          </Stack>
        </ScrollArea>
      </KeyboardArea>
    </Screen>
  );
}
