import { toErrorText } from "@fm/api";
import {
  useCreateRecipe,
  useRecipe,
  useRecipeCategories,
  useRecipeSubcategories,
  useUpdateRecipe,
  useUploadRecipeImage,
} from "@fm/api/recipes";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { useRef, useState } from "react";
import { Image, KeyboardAvoidingView, Pressable, ScrollView, Text, View } from "react-native";
import { Icon, organic, ErrorText, Chip, DashedButton, Display, Field, Kicker, PrimaryButton, RoundButton, Screen, StarPicker } from "@fm/ui";

import { useI18n } from "../../../components/i18n/index.tsx";
import { formatMacro } from "../../../components/organic/format.ts";

interface IngredientRow {
  name: string;
  amount: string;
  unit: string;
}

interface StepRow {
  instruction: string;
  durationMinutes: string;
}

export default function RecipeEditScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RecipeEditForm key={id} id={id} />;
}

function RecipeEditForm({ id }: { id: string }) {
  const router = useRouter();
  const { t, format } = useI18n();
  const isNew = id === "new";
  const recipe = useRecipe(isNew ? "" : id);
  const categories = useRecipeCategories();
  const createRecipe = useCreateRecipe();
  const updateRecipe = useUpdateRecipe();
  const uploadImage = useUploadRecipeImage();

  const [pickedImage, setPickedImage] = useState<{ uri: string; base64: string; contentType: string } | null>(
    null,
  );
  const [initialized, setInitialized] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const savingRef = useRef(false);
  const savedRecipeId = useRef(isNew ? null : id);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [servings, setServings] = useState("1");
  const [prepMinutes, setPrepMinutes] = useState("0");
  const [cookMinutes, setCookMinutes] = useState("0");
  const [categoryId, setCategoryId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [notes, setNotes] = useState("");
  const [rating, setRating] = useState(0);
  const [kcal, setKcal] = useState("");
  const [proteinG, setProteinG] = useState("");
  const [fatG, setFatG] = useState("");
  const [carbsG, setCarbsG] = useState("");
  const [ingredients, setIngredients] = useState<IngredientRow[]>([{ name: "", amount: "", unit: "" }]);
  const [steps, setSteps] = useState<StepRow[]>([{ instruction: "", durationMinutes: "" }]);

  const subcategories = useRecipeSubcategories(categoryId);

  if (!isNew && recipe.isPending) return <Placeholder label={t("recipeEdit.openingRecipe")} />;
  if (!isNew && recipe.isError) {
    return <Placeholder label={toErrorText(recipe.error, t("common.loadFailed"))} />;
  }
  if (!isNew && recipe.data && !initialized) {
    setInitialized(true);
    const r = recipe.data;
    setTitle(r.title);
    setDescription(r.description);
    setServings(`${r.servings}`);
    setPrepMinutes(`${Math.floor(r.prepSeconds / 60)}`);
    setCookMinutes(`${Math.floor(r.cookSeconds / 60)}`);
    setCategoryId(r.categoryId);
    setSubcategoryId(r.subcategoryId);
    setNotes(r.notes);
    setRating(r.rating);
    setKcal(r.nutrition?.kcal ? `${r.nutrition.kcal}` : "");
    setProteinG(r.nutrition?.proteinG ? formatMacro(r.nutrition.proteinG, format.number) : "");
    setFatG(r.nutrition?.fatG ? formatMacro(r.nutrition.fatG, format.number) : "");
    setCarbsG(r.nutrition?.carbsG ? formatMacro(r.nutrition.carbsG, format.number) : "");
    setIngredients(
      r.ingredients.length > 0
        ? r.ingredients.map((i) => ({ name: i.name, amount: i.amount, unit: i.unit }))
        : [{ name: "", amount: "", unit: "" }],
    );
    setSteps(
      r.steps.length > 0
        ? r.steps.map((s) => ({
            instruction: s.instruction,
            durationMinutes: s.durationSeconds > 0 ? `${Math.round(s.durationSeconds / 60)}` : "",
          }))
        : [{ instruction: "", durationMinutes: "" }],
    );
  }

  const pickImage = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      base64: true,
      quality: 1,
    });
    const asset = result.assets?.[0];
    if (result.canceled || !asset?.base64) return;
    setPickedImage({ uri: asset.uri, base64: asset.base64, contentType: asset.mimeType ?? "image/jpeg" });
  };

  const submit = async () => {
    if (savingRef.current || title.trim() === "") return;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    const payload = {
      title: title.trim(),
      description: description.trim(),
      categoryId,
      subcategoryId,
      servings: parseInt(servings) || 1,
      prepSeconds: (parseInt(prepMinutes) || 0) * 60,
      cookSeconds: (parseInt(cookMinutes) || 0) * 60,
      notes: notes.trim(),
      rating,
      nutrition: {
        kcal: parseNumber(kcal),
        proteinG: parseNumber(proteinG),
        fatG: parseNumber(fatG),
        carbsG: parseNumber(carbsG),
      },
      ingredients: ingredients
        .filter((i) => i.name.trim() !== "")
        .map((i) => ({ name: i.name.trim(), amount: i.amount.trim(), unit: i.unit.trim() })),
      steps: steps
        .filter((s) => s.instruction.trim() !== "")
        .map((s, idx) => ({
          position: idx + 1,
          instruction: s.instruction.trim(),
          durationSeconds: (parseInt(s.durationMinutes) || 0) * 60,
        })),
    };

    try {
      let recipeId = savedRecipeId.current;
      if (recipeId === null) {
        const created = await createRecipe.mutateAsync(payload);
        if (!created) throw new Error(t("recipeEdit.saveFailed"));
        recipeId = created.id;
        savedRecipeId.current = recipeId;
      } else {
        await updateRecipe.mutateAsync({ ...payload, recipeId });
      }
      if (pickedImage) {
        await uploadImage.mutateAsync({
          recipeId,
          imageData: base64ToBytes(pickedImage.base64),
          contentType: pickedImage.contentType,
        });
      }
      router.replace(`/(app)/recipe/${recipeId}`);
    } catch (error) {
      setSaveError(toErrorText(error, t("recipeEdit.saveFailed")));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const existingImage = !isNew ? recipe.data?.imageUrl : undefined;

  return (
    <Screen edges={["top", "bottom"]}>
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerClassName="gap-5 px-5.5 pb-2xl pt-sm"
        >
          <View className="flex-row items-center gap-3.25">
            <RoundButton icon="close" label={t("recipeEdit.cancel")} onPress={() => router.back()} />
            <Display size={24}>{isNew ? t("recipeEdit.newRecipe") : t("recipeEdit.editRecipe")}</Display>
          </View>

          <View className="flex-row items-center gap-lg">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("recipeEdit.addAPhoto")}
              onPress={() => void pickImage()}
              className="h-[104px] w-[104px] flex-none items-center justify-center overflow-hidden rounded-full bg-accent-200"
            >
              {pickedImage || (existingImage !== undefined && existingImage !== "") ? (
                <Image
                  source={{ uri: pickedImage?.uri ?? existingImage }}
                  className="h-[104px] w-[104px]"
                  resizeMode="contain"
                />
              ) : (
                <Icon name="plus" size={26} color={organic.accent[700]} />
              )}
            </Pressable>
            <Text className="flex-1 font-fig-semi text-13.5 leading-[20px] text-neutral-600">
              {t("recipeEdit.photoHint")}
            </Text>
          </View>

          <Field testID="recipe-name" label={t("recipeEdit.name")} value={title} onChangeText={setTitle} placeholder={t("recipeEdit.namePlaceholder")} />
          <Field
            testID="recipe-description"
            label={t("recipeEdit.description")}
            value={description}
            onChangeText={setDescription}
            placeholder={t("recipeEdit.descriptionPlaceholder")}
          />

          {categories.data && categories.data.length > 0 && (
            <View>
              <Kicker className="mb-2.5">{t("recipeEdit.category")}</Kicker>
              <View className="flex-row flex-wrap gap-sm">
                <Chip
                  label={t("common.none")}
                  active={categoryId === ""}
                  onPress={() => {
                    setCategoryId("");
                    setSubcategoryId("");
                  }}
                />
                {categories.data.map((c) => (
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
            </View>
          )}

          {categoryId !== "" && subcategories.data && subcategories.data.length > 0 && (
            <View>
              <Kicker className="mb-2.5">{t("recipeEdit.subcategory")}</Kicker>
              <View className="flex-row flex-wrap gap-sm">
                <Chip
                  label={t("common.none")}
                  active={subcategoryId === ""}
                  onPress={() => setSubcategoryId("")}
                  tone="accent2"
                />
                {subcategories.data.map((s) => (
                  <Chip
                    key={s.id}
                    label={s.name}
                    active={subcategoryId === s.id}
                    onPress={() => setSubcategoryId(s.id)}
                    tone="accent2"
                  />
                ))}
              </View>
            </View>
          )}

          <View className="flex-row gap-3">
            <Field
              className="flex-1"
              testID="recipe-servings"
              label={t("recipeEdit.servings")}
              value={servings}
              onChangeText={setServings}
              keyboardType="numeric"
            />
            <Field
              className="flex-1"
              label={t("recipeEdit.prepMinutes")}
              value={prepMinutes}
              onChangeText={setPrepMinutes}
              keyboardType="numeric"
            />
            <Field
              className="flex-1"
              label={t("recipeEdit.cookMinutes")}
              value={cookMinutes}
              onChangeText={setCookMinutes}
              keyboardType="numeric"
            />
          </View>

          <View>
            <Kicker className="mb-2.5">{t("recipeEdit.perServing")}</Kicker>
            <View className="flex-row gap-3">
              <Field
                className="flex-1"
                label={t("recipeEdit.kcal")}
                value={kcal}
                onChangeText={setKcal}
                keyboardType="numeric"
              />
              <Field
                className="flex-1"
                label={t("recipeEdit.proteinG")}
                value={proteinG}
                onChangeText={setProteinG}
                keyboardType="numeric"
              />
              <Field
                className="flex-1"
                label={t("recipeEdit.fatG")}
                value={fatG}
                onChangeText={setFatG}
                keyboardType="numeric"
              />
              <Field
                className="flex-1"
                label={t("recipeEdit.carbsG")}
                value={carbsG}
                onChangeText={setCarbsG}
                keyboardType="numeric"
              />
            </View>
          </View>

          <View>
            <Kicker className="mb-2.5">{t("recipeEdit.rating")}</Kicker>
            <StarPicker rating={rating} onChange={setRating} />
          </View>

          <View>
            <Kicker className="mb-2.5">{t("recipeEdit.ingredients")}</Kicker>
            <View className="gap-sm">
              {ingredients.map((ing, idx) => (
                <View key={idx} className="flex-row items-end gap-sm">
                  <Field
                    className="flex-1"
                    testID={`ingredient-name-${idx}`}
                    label={idx === 0 ? t("recipeEdit.ingredientName") : ""}
                    value={ing.name}
                    onChangeText={(v) => updateRow(ingredients, setIngredients, idx, { name: v })}
                    placeholder={t("recipeEdit.ingredientNamePlaceholder")}
                  />
                  <Field
                    className="w-[76px]"
                    testID={`ingredient-amount-${idx}`}
                    label={idx === 0 ? t("recipeEdit.amount") : ""}
                    value={ing.amount}
                    onChangeText={(v) => updateRow(ingredients, setIngredients, idx, { amount: v })}
                    placeholder={t("recipeEdit.amountPlaceholder")}
                  />
                  <Field
                    className="w-[64px]"
                    testID={`ingredient-unit-${idx}`}
                    label={idx === 0 ? t("recipeEdit.unit") : ""}
                    value={ing.unit}
                    onChangeText={(v) => updateRow(ingredients, setIngredients, idx, { unit: v })}
                    placeholder={t("recipeEdit.unitPlaceholder")}
                  />
                </View>
              ))}
              <DashedButton
                title={t("recipeEdit.addIngredient")}
                onPress={() => setIngredients([...ingredients, { name: "", amount: "", unit: "" }])}
              />
            </View>
          </View>

          <View>
            <Kicker className="mb-2.5">{t("recipeEdit.steps")}</Kicker>
            <View className="gap-2.5">
              {steps.map((step, idx) => (
                <View key={idx} className="gap-sm rounded-2xl bg-neutral-100 px-3.5 py-3.5">
                  <View className="flex-row items-center gap-2.5">
                    <View className="h-[26px] w-[26px] items-center justify-center rounded-full bg-accent2-300">
                      <Text className="font-cap text-13 text-accent2-900">{idx + 1}</Text>
                    </View>
                    <Text className="font-fig-bold text-12.5 text-neutral-600">
                      {t("recipeEdit.stepNumber", { number: idx + 1 })}
                    </Text>
                  </View>
                  <Field
                    testID={`step-${idx}`}
                    label={t("recipeEdit.instruction")}
                    value={step.instruction}
                    onChangeText={(v) => updateRow(steps, setSteps, idx, { instruction: v })}
                    multiline
                    placeholder={t("recipeEdit.instructionPlaceholder")}
                  />
                  <Field
                    label={t("recipeEdit.timerMinutes")}
                    value={step.durationMinutes}
                    onChangeText={(v) => updateRow(steps, setSteps, idx, { durationMinutes: v })}
                    keyboardType="numeric"
                    placeholder="0"
                  />
                </View>
              ))}
              <DashedButton
                title={t("recipeEdit.addStep")}
                onPress={() => setSteps([...steps, { instruction: "", durationMinutes: "" }])}
              />
            </View>
          </View>

          <Field
            label={t("recipeEdit.notes")}
            value={notes}
            onChangeText={setNotes}
            multiline
            placeholder={t("recipeEdit.notesPlaceholder")}
          />

          {saveError ? <ErrorText>{saveError}</ErrorText> : null}
          <PrimaryButton
            testID="recipe-save"
            title={
              saving
                ? t("recipeEdit.saving")
                : isNew
                  ? t("recipeEdit.saveRecipe")
                  : t("recipeEdit.saveChanges")
            }
            disabled={title.trim() === "" || saving}
            onPress={() => void submit()}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

function parseNumber(text: string): number {
  const n = parseFloat(text.replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function Placeholder({ label }: { label: string }) {
  return (
    <Screen>
      <View className="flex-1 items-center justify-center px-5.5">
        <Text className="text-center font-fig-semi text-14 text-neutral-600">{label}</Text>
      </View>
    </Screen>
  );
}

function updateRow<T extends object>(rows: T[], setRows: (r: T[]) => void, idx: number, patch: Partial<T>) {
  const next = [...rows];
  next[idx] = { ...next[idx], ...patch } as T;
  setRows(next);
}

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/=+$/, "");
  const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let byteIndex = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = BASE64_ALPHABET.indexOf(clean[i] ?? "=");
    const c1 = BASE64_ALPHABET.indexOf(clean[i + 1] ?? "=");
    const c2 = BASE64_ALPHABET.indexOf(clean[i + 2] ?? "=");
    const c3 = BASE64_ALPHABET.indexOf(clean[i + 3] ?? "=");
    const chunk = (c0 << 18) | (c1 << 12) | ((c2 & 63) << 6) | (c3 & 63);
    bytes[byteIndex++] = (chunk >> 16) & 0xff;
    if (clean[i + 2] !== undefined) bytes[byteIndex++] = (chunk >> 8) & 0xff;
    if (clean[i + 3] !== undefined) bytes[byteIndex++] = chunk & 0xff;
  }
  return bytes;
}
