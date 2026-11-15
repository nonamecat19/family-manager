import { useMealPlan, usePlanMeal, useRecipes, useRemoveMealPlanEntry, useSumIngredients } from "@fm/api/recipes";
import { MealSlot } from "@fm/sdk/recipes/v1/recipes_pb";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Chip, DashedButton, Display, Inline, Screen, ScrollBody, SegTabs, Sheet, Stack, Text, showAlert } from "@fm/ui";
import { BasketRow, PlanDay, PlanSummary, RecipePicker } from "@fm/ui/recipes";

import { useI18n, type TranslationKey } from "../../components/i18n/index.tsx";
import { formatDuration, formatTotalTime, metaLine } from "../../components/organic/format.ts";
import { buildWeek, weekRange } from "../../components/organic/week.ts";
import { useBasket } from "../../providers/basket.tsx";

const TABS = ["Basket", "Week"] as const;
type Tab = (typeof TABS)[number];

const SLOTS: { labelKey: TranslationKey; value: MealSlot }[] = [
  { labelKey: "mealPlan.slotBreakfast", value: MealSlot.BREAKFAST },
  { labelKey: "mealPlan.slotLunch", value: MealSlot.LUNCH },
  { labelKey: "mealPlan.slotDinner", value: MealSlot.DINNER },
  { labelKey: "mealPlan.slotSnack", value: MealSlot.SNACK },
  { labelKey: "mealPlan.slotDessert", value: MealSlot.DESSERT },
];

const SLOT_LABEL_KEYS: Record<number, TranslationKey> = {
  0: "mealPlan.slotMeal",
  1: "mealPlan.slotBreakfast",
  2: "mealPlan.slotLunch",
  3: "mealPlan.slotDinner",
  4: "mealPlan.slotSnack",
  5: "mealPlan.slotDessert",
};

export default function PlanScreen() {
  const router = useRouter();
  const { t, format } = useI18n();
  const [tab, setTab] = useState<Tab>("Basket");
  const basket = useBasket();
  const totals = useSumIngredients(basket.items);
  const all = useRecipes();
  const { from, to } = weekRange(new Date());
  const plan = useMealPlan(from, to);
  const planMeal = usePlanMeal();
  const removeEntry = useRemoveMealPlanEntry();
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [slot, setSlot] = useState<MealSlot>(MealSlot.DINNER);

  const recipes = all.data ?? [];
  const recipeOf = (recipeId: string) => recipes.find((r) => r.id === recipeId);
  const chosen = basket.items.map((item) => recipeOf(item.recipeId)).filter((r): r is NonNullable<typeof r> => r !== undefined);
  const totalSeconds = chosen.reduce((sum, r) => sum + (r.prepSeconds + r.cookSeconds) * basket.batchesOf(r.id), 0);
  const batches = basket.items.reduce((n, i) => n + basket.batchesOf(i.recipeId), 0);
  const days = buildWeek(new Date(), format.weekdayShort);
  const entries = plan.data ?? [];
  const slotLabel = (value: number) => t(SLOT_LABEL_KEYS[value] ?? "mealPlan.slotMeal");

  return (
    <Screen>
      <ScrollBody>
        <Display size={28}>{t("mealPlan.title")}</Display>
        <SegTabs options={TABS} value={tab} onChange={setTab} labels={{ Basket: t("mealPlan.tabBasket"), Week: t("mealPlan.tabWeek") }} />

        {tab === "Basket" ? (
          <Stack gap="sm">
            {basket.items.map((item, index) => {
              const r = recipeOf(item.recipeId);
              return (
                <BasketRow
                  key={item.recipeId}
                  title={r?.title ?? t("mealPlan.loading")}
                  meta={r ? metaLine([formatDuration(r.prepSeconds + r.cookSeconds, t), r.rating > 0 ? `${r.rating}.0 ★` : undefined]) : undefined}
                  tintKey={r?.categoryId}
                  index={index}
                  batches={basket.batchesOf(item.recipeId)}
                  onChangeBatches={(n) => basket.setBatches(item.recipeId, n)}
                  batchesLabel={r?.title ? t("mealPlan.batchesOf", { title: r.title }) : t("mealPlan.batchesOfRecipe")}
                />
              );
            })}

            <DashedButton
              title={basket.items.length === 0 ? t("mealPlan.pickFirstRecipe") : t("mealPlan.addAnotherRecipe")}
              onPress={() => router.push("/(app)/recipes")}
            />

            {basket.items.length > 0 && (
              <PlanSummary
                summary={t("mealPlan.recipesAndBatches", {
                  recipes: t("plurals.recipesCount", { count: basket.items.length }),
                  batches: t("plurals.batchesCount", { count: batches }),
                })}
                total={formatTotalTime(totalSeconds, t)}
                action={
                  totals.data && totals.data.length > 0
                    ? t("mealPlan.shoppingListItems", { count: totals.data.length })
                    : t("mealPlan.generateShoppingList")
                }
                onAction={() => router.push("/(app)/basket")}
              />
            )}
          </Stack>
        ) : (
          <Stack gap="sm">
            {days.map((day) => {
              const dayEntries = entries.filter((e) => e.date === day.iso);
              const state = dayEntries.length === 0 ? t("mealPlan.nothingPlanned") : t("mealPlan.addAnother");
              return (
                <PlanDay
                  key={day.iso}
                  name={day.name}
                  num={day.num}
                  today={day.isToday}
                  meals={dayEntries.map((entry) => {
                    const recipe = recipeOf(entry.recipeId);
                    const title = recipe?.title ?? t("mealPlan.unknownRecipe");
                    return {
                      id: entry.id,
                      title,
                      slot: slotLabel(entry.slot),
                      tintKey: recipe?.categoryId,
                      label: t("mealPlan.removeMealFromDay", { title, slot: slotLabel(entry.slot), day: day.name }),
                    };
                  })}
                  onMeal={(meal) =>
                    showAlert(t("mealPlan.removeFromWeekTitle"), recipeOf(entries.find((e) => e.id === meal.id)?.recipeId ?? "")?.title ?? t("mealPlan.thisMeal"), [
                      { text: t("common.keep"), style: "cancel" },
                      { text: t("common.remove"), style: "destructive", onPress: () => removeEntry.mutate(meal.id) },
                    ])
                  }
                  mealTestID="plan-entry"
                  addTitle={state}
                  addLabel={t("mealPlan.planAMealForDay", { state, day: day.name, num: day.num })}
                  addTestID={`plan-day-${day.iso}`}
                  onAdd={() => setAddingTo(day.iso)}
                />
              );
            })}

            <Sheet visible={addingTo !== null} onClose={() => setAddingTo(null)} title={t("mealPlan.planAMeal")}>
              <Stack gap="xl">
                <Stack gap="sm">
                  <Text variant="kicker" tone="muted">{t("mealPlan.slot")}</Text>
                  <Inline wrap gap="sm">
                    {SLOTS.map((s) => (
                      <Chip key={s.labelKey} testID={`slot-${s.value}`} label={t(s.labelKey)} active={s.value === slot} onPress={() => setSlot(s.value)} />
                    ))}
                  </Inline>
                </Stack>
                <Stack gap="sm">
                  <Text variant="kicker" tone="muted">{t("mealPlan.recipe")}</Text>
                  <RecipePicker
                    recipes={recipes.map((r) => ({ id: r.id, title: r.title, tintKey: r.categoryId }))}
                    itemTestID="plan-recipe"
                    empty={t("mealPlan.noRecipesYet")}
                    onPick={(r) => {
                      if (addingTo === null) return;
                      planMeal.mutate({ recipeId: r.id, date: addingTo, slot, servings: 0 });
                      setAddingTo(null);
                    }}
                  />
                </Stack>
              </Stack>
            </Sheet>
          </Stack>
        )}
      </ScrollBody>
    </Screen>
  );
}
