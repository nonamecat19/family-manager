import { toErrorText } from "@fm/api";
import { useRecipeCategories, useRecipeSubcategories } from "@fm/api/recipes";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  Box,
  Chip,
  Display,
  EmptyState,
  ErrorText,
  Inline,
  KeyboardArea,
  PrimaryButton,
  RoundButton,
  Screen,
  ScrollBody,
  Stack,
  Text,
  TextArea,
  TextField,
} from "@fm/ui";
import { IngredientEditor, PhotoPicker, StarPicker, StepEditor } from "@fm/ui/recipes";

import { useI18n } from "../../../components/i18n/index.tsx";
import { useRecipeDraft } from "../../../components/recipeDraft.ts";
import { EMPTY_INGREDIENT, EMPTY_STEP, patchRow } from "../../../components/recipeForm.ts";

export default function RecipeEditScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { t } = useI18n();
  const draft = useRecipeDraft(id, (recipeId) => router.replace(`/(app)/recipe/${recipeId}`));
  const { fields, update } = draft;
  const categories = useRecipeCategories();
  const subcategories = useRecipeSubcategories(fields.categoryId);

  if (!draft.isNew && (draft.recipe.isPending || draft.recipe.isError)) {
    return (
      <Screen>
        <EmptyState
          title={draft.recipe.isError ? toErrorText(draft.recipe.error, t("common.loadFailed")) : t("recipeEdit.openingRecipe")}
        />
      </Screen>
    );
  }

  const imageUrl = draft.pickedImage?.uri ?? (draft.existingImage || undefined);

  return (
    <Screen edges={["top", "bottom"]}>
      <KeyboardArea>
        <ScrollBody>
          <Inline gap="md">
            <RoundButton icon="close" label={t("recipeEdit.cancel")} onPress={() => router.back()} />
            <Display size={24}>{draft.isNew ? t("recipeEdit.newRecipe") : t("recipeEdit.editRecipe")}</Display>
          </Inline>

          <PhotoPicker imageUrl={imageUrl} label={t("recipeEdit.addAPhoto")} hint={t("recipeEdit.photoHint")} onPress={() => void draft.pickImage()} />

          <TextField
            testID="recipe-name"
            label={t("recipeEdit.name")}
            value={fields.title}
            onChangeText={(title) => update({ title })}
            placeholder={t("recipeEdit.namePlaceholder")}
          />
          <TextField
            testID="recipe-description"
            label={t("recipeEdit.description")}
            value={fields.description}
            onChangeText={(description) => update({ description })}
            placeholder={t("recipeEdit.descriptionPlaceholder")}
          />

          {categories.data && categories.data.length > 0 && (
            <Stack gap="sm">
              <Text variant="kicker" tone="muted">{t("recipeEdit.category")}</Text>
              <Inline wrap gap="sm">
                <Chip label={t("common.none")} active={fields.categoryId === ""} onPress={() => update({ categoryId: "", subcategoryId: "" })} />
                {categories.data.map((c) => (
                  <Chip key={c.id} label={c.name} active={fields.categoryId === c.id} onPress={() => update({ categoryId: c.id, subcategoryId: "" })} />
                ))}
              </Inline>
            </Stack>
          )}

          {fields.categoryId !== "" && subcategories.data && subcategories.data.length > 0 && (
            <Stack gap="sm">
              <Text variant="kicker" tone="muted">{t("recipeEdit.subcategory")}</Text>
              <Inline wrap gap="sm">
                <Chip label={t("common.none")} active={fields.subcategoryId === ""} onPress={() => update({ subcategoryId: "" })} tone="accent2" />
                {subcategories.data.map((s) => (
                  <Chip key={s.id} label={s.name} active={fields.subcategoryId === s.id} onPress={() => update({ subcategoryId: s.id })} tone="accent2" />
                ))}
              </Inline>
            </Stack>
          )}

          <Inline gap="md" align="start">
            <Box grow>
              <TextField
                testID="recipe-servings"
                label={t("recipeEdit.servings")}
                value={fields.servings}
                onChangeText={(servings) => update({ servings })}
                keyboardType="numeric"
              />
            </Box>
            <Box grow>
              <TextField label={t("recipeEdit.prepMinutes")} value={fields.prepMinutes} onChangeText={(prepMinutes) => update({ prepMinutes })} keyboardType="numeric" />
            </Box>
            <Box grow>
              <TextField label={t("recipeEdit.cookMinutes")} value={fields.cookMinutes} onChangeText={(cookMinutes) => update({ cookMinutes })} keyboardType="numeric" />
            </Box>
          </Inline>

          <Stack gap="sm">
            <Text variant="kicker" tone="muted">{t("recipeEdit.perServing")}</Text>
            <Inline gap="md" align="start">
              <Box grow>
                <TextField label={t("recipeEdit.kcal")} value={fields.kcal} onChangeText={(kcal) => update({ kcal })} keyboardType="numeric" />
              </Box>
              <Box grow>
                <TextField label={t("recipeEdit.proteinG")} value={fields.proteinG} onChangeText={(proteinG) => update({ proteinG })} keyboardType="numeric" />
              </Box>
              <Box grow>
                <TextField label={t("recipeEdit.fatG")} value={fields.fatG} onChangeText={(fatG) => update({ fatG })} keyboardType="numeric" />
              </Box>
              <Box grow>
                <TextField label={t("recipeEdit.carbsG")} value={fields.carbsG} onChangeText={(carbsG) => update({ carbsG })} keyboardType="numeric" />
              </Box>
            </Inline>
          </Stack>

          <Stack gap="sm">
            <Text variant="kicker" tone="muted">{t("recipeEdit.rating")}</Text>
            <StarPicker rating={fields.rating} onChange={(rating) => update({ rating })} />
          </Stack>

          <IngredientEditor
            rows={fields.ingredients}
            strings={{
              title: t("recipeEdit.ingredients"),
              name: t("recipeEdit.ingredientName"),
              namePlaceholder: t("recipeEdit.ingredientNamePlaceholder"),
              amount: t("recipeEdit.amount"),
              amountPlaceholder: t("recipeEdit.amountPlaceholder"),
              unit: t("recipeEdit.unit"),
              unitPlaceholder: t("recipeEdit.unitPlaceholder"),
              add: t("recipeEdit.addIngredient"),
            }}
            onChange={(index, patch) => update({ ingredients: patchRow(fields.ingredients, index, patch) })}
            onAdd={() => update({ ingredients: [...fields.ingredients, EMPTY_INGREDIENT] })}
          />

          <StepEditor
            rows={fields.steps}
            strings={{
              title: t("recipeEdit.steps"),
              step: (number) => t("recipeEdit.stepNumber", { number }),
              instruction: t("recipeEdit.instruction"),
              instructionPlaceholder: t("recipeEdit.instructionPlaceholder"),
              timer: t("recipeEdit.timerMinutes"),
              add: t("recipeEdit.addStep"),
            }}
            onChange={(index, patch) => update({ steps: patchRow(fields.steps, index, patch) })}
            onAdd={() => update({ steps: [...fields.steps, EMPTY_STEP] })}
          />

          <TextArea
            label={t("recipeEdit.notes")}
            value={fields.notes}
            onChangeText={(notes) => update({ notes })}
            placeholder={t("recipeEdit.notesPlaceholder")}
          />

          {draft.saveError ? <ErrorText>{draft.saveError}</ErrorText> : null}
          <PrimaryButton
            testID="recipe-save"
            title={draft.saving ? t("recipeEdit.saving") : draft.isNew ? t("recipeEdit.saveRecipe") : t("recipeEdit.saveChanges")}
            disabled={fields.title.trim() === "" || draft.saving}
            onPress={() => void draft.submit()}
          />
        </ScrollBody>
      </KeyboardArea>
    </Screen>
  );
}
