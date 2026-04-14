export interface IngredientRow {
  name: string;
  amount: string;
  unit: string;
}

export interface StepRow {
  instruction: string;
  durationMinutes: string;
}

export interface RecipeFields {
  title: string;
  description: string;
  servings: string;
  prepMinutes: string;
  cookMinutes: string;
  categoryId: string;
  subcategoryId: string;
  notes: string;
  rating: number;
  kcal: string;
  proteinG: string;
  fatG: string;
  carbsG: string;
  ingredients: IngredientRow[];
  steps: StepRow[];
}

export interface RecipeSource {
  title: string;
  description: string;
  servings: number;
  prepSeconds: number;
  cookSeconds: number;
  categoryId: string;
  subcategoryId: string;
  notes: string;
  rating: number;
  nutrition?: { kcal: number; proteinG: number; fatG: number; carbsG: number };
  ingredients: { name: string; amount: string; unit: string }[];
  steps: { instruction: string; durationSeconds: number }[];
}

export const EMPTY_INGREDIENT: IngredientRow = { name: "", amount: "", unit: "" };
export const EMPTY_STEP: StepRow = { instruction: "", durationMinutes: "" };

export const EMPTY_FIELDS: RecipeFields = {
  title: "",
  description: "",
  servings: "1",
  prepMinutes: "0",
  cookMinutes: "0",
  categoryId: "",
  subcategoryId: "",
  notes: "",
  rating: 0,
  kcal: "",
  proteinG: "",
  fatG: "",
  carbsG: "",
  ingredients: [EMPTY_INGREDIENT],
  steps: [EMPTY_STEP],
};

export function fieldsFrom(r: RecipeSource, formatMacro: (grams: number) => string): RecipeFields {
  return {
    title: r.title,
    description: r.description,
    servings: `${r.servings}`,
    prepMinutes: `${Math.floor(r.prepSeconds / 60)}`,
    cookMinutes: `${Math.floor(r.cookSeconds / 60)}`,
    categoryId: r.categoryId,
    subcategoryId: r.subcategoryId,
    notes: r.notes,
    rating: r.rating,
    kcal: r.nutrition?.kcal ? `${r.nutrition.kcal}` : "",
    proteinG: r.nutrition?.proteinG ? formatMacro(r.nutrition.proteinG) : "",
    fatG: r.nutrition?.fatG ? formatMacro(r.nutrition.fatG) : "",
    carbsG: r.nutrition?.carbsG ? formatMacro(r.nutrition.carbsG) : "",
    ingredients:
      r.ingredients.length > 0
        ? r.ingredients.map((i) => ({ name: i.name, amount: i.amount, unit: i.unit }))
        : [EMPTY_INGREDIENT],
    steps:
      r.steps.length > 0
        ? r.steps.map((s) => ({
            instruction: s.instruction,
            durationMinutes: s.durationSeconds > 0 ? `${Math.round(s.durationSeconds / 60)}` : "",
          }))
        : [EMPTY_STEP],
  };
}

export function parseNumber(text: string): number {
  const n = parseFloat(text.replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function recipePayload(f: RecipeFields) {
  return {
    title: f.title.trim(),
    description: f.description.trim(),
    categoryId: f.categoryId,
    subcategoryId: f.subcategoryId,
    servings: parseInt(f.servings) || 1,
    prepSeconds: (parseInt(f.prepMinutes) || 0) * 60,
    cookSeconds: (parseInt(f.cookMinutes) || 0) * 60,
    notes: f.notes.trim(),
    rating: f.rating,
    nutrition: {
      kcal: parseNumber(f.kcal),
      proteinG: parseNumber(f.proteinG),
      fatG: parseNumber(f.fatG),
      carbsG: parseNumber(f.carbsG),
    },
    ingredients: f.ingredients
      .filter((i) => i.name.trim() !== "")
      .map((i) => ({ name: i.name.trim(), amount: i.amount.trim(), unit: i.unit.trim() })),
    steps: f.steps
      .filter((s) => s.instruction.trim() !== "")
      .map((s, idx) => ({
        position: idx + 1,
        instruction: s.instruction.trim(),
        durationSeconds: (parseInt(s.durationMinutes) || 0) * 60,
      })),
  };
}

export function patchRow<T extends object>(rows: T[], idx: number, patch: Partial<T>): T[] {
  const next = [...rows];
  next[idx] = { ...next[idx], ...patch } as T;
  return next;
}

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function base64ToBytes(base64: string): Uint8Array {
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
