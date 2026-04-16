import { toErrorText } from "@fm/api";
import { useCreateRecipe, useRecipe, useUpdateRecipe, useUploadRecipeImage } from "@fm/api/recipes";
import * as ImagePicker from "expo-image-picker";
import { useRef, useState } from "react";

import { useI18n } from "./i18n/index.tsx";
import { formatMacro } from "./organic/format.ts";
import { base64ToBytes, EMPTY_FIELDS, fieldsFrom, recipePayload, type RecipeFields } from "./recipeForm.ts";

interface PickedImage {
  uri: string;
  base64: string;
  contentType: string;
}

interface Draft {
  id: string;
  initialized: boolean;
  fields: RecipeFields;
  pickedImage: PickedImage | null;
  saving: boolean;
  saveError: string | null;
}

function emptyDraft(id: string): Draft {
  return { id, initialized: false, fields: EMPTY_FIELDS, pickedImage: null, saving: false, saveError: null };
}

export function useRecipeDraft(id: string, onSaved: (recipeId: string) => void) {
  const { t, format } = useI18n();
  const isNew = id === "new";
  const recipe = useRecipe(isNew ? "" : id);
  const createRecipe = useCreateRecipe();
  const updateRecipe = useUpdateRecipe();
  const uploadImage = useUploadRecipeImage();

  const [draft, setDraft] = useState<Draft>(() => emptyDraft(id));
  const current = draft.id === id ? draft : emptyDraft(id);
  if (draft.id !== id) setDraft(current);

  const saved = useRef<{ id: string; recipeId: string | null; saving: boolean }>({ id, recipeId: isNew ? null : id, saving: false });
  if (saved.current.id !== id) saved.current = { id, recipeId: isNew ? null : id, saving: false };

  if (!isNew && recipe.data && !current.initialized) {
    setDraft({
      ...current,
      initialized: true,
      fields: fieldsFrom(recipe.data, (grams) => formatMacro(grams, format.number)),
    });
  }

  const update = (patch: Partial<RecipeFields>) =>
    setDraft((d) => (d.id === id ? { ...d, fields: { ...d.fields, ...patch } } : d));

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
    const picked = { uri: asset.uri, base64: asset.base64, contentType: asset.mimeType ?? "image/jpeg" };
    setDraft((d) => (d.id === id ? { ...d, pickedImage: picked } : d));
  };

  const submit = async () => {
    const target = saved.current;
    if (target.saving || current.fields.title.trim() === "") return;
    target.saving = true;
    setDraft((d) => (d.id === id ? { ...d, saving: true, saveError: null } : d));
    const payload = recipePayload(current.fields);
    let failure: string | null = null;
    try {
      let recipeId = target.recipeId;
      if (recipeId === null) {
        const created = await createRecipe.mutateAsync(payload);
        if (!created) throw new Error(t("recipeEdit.saveFailed"));
        recipeId = created.id;
        target.recipeId = recipeId;
      } else {
        await updateRecipe.mutateAsync({ ...payload, recipeId });
      }
      if (current.pickedImage) {
        await uploadImage.mutateAsync({
          recipeId,
          imageData: base64ToBytes(current.pickedImage.base64),
          contentType: current.pickedImage.contentType,
        });
      }
      onSaved(recipeId);
    } catch (error) {
      failure = toErrorText(error, t("recipeEdit.saveFailed"));
    } finally {
      target.saving = false;
      setDraft((d) => (d.id === id ? { ...d, saving: false, saveError: failure } : d));
    }
  };

  return {
    isNew,
    recipe,
    fields: current.fields,
    update,
    pickedImage: current.pickedImage,
    existingImage: isNew ? undefined : recipe.data?.imageUrl,
    pickImage,
    submit,
    saving: current.saving,
    saveError: current.saveError,
  };
}
