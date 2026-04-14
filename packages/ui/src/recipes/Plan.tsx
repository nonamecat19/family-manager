import { Pressable, ScrollView, Text, View } from "react-native";

import { PrimaryButton } from "../actions/deprecated.tsx";
import { Avatar } from "../data/Avatar.tsx";
import { Stepper } from "../forms/Stepper.tsx";
import { Icon } from "../icons.tsx";
import { initialOf } from "../tokens.ts";
import { useTheme } from "../theme.tsx";
import { recipeTint } from "./tint.ts";

export interface BasketRowProps {
  title: string;
  meta?: string;
  tintKey?: string;
  index?: number;
  batches: number;
  onChangeBatches: (batches: number) => void;
  batchesLabel: string;
  testID?: string;
}

export function BasketRow({ title, meta, tintKey, index = 0, batches, onChangeBatches, batchesLabel, testID }: BasketRowProps) {
  const t = useTheme();
  return (
    <View testID={testID} className="flex-row items-center gap-3.25 rounded-2xl py-3 pl-3 pr-3.5" style={{ backgroundColor: t.neutral[100] }}>
      <Avatar initial={initialOf(title)} tint={recipeTint(t, tintKey, index)} size={52} />
      <View className="min-w-0 flex-1">
        <Text numberOfLines={1} style={{ color: t.text, fontFamily: t.fonts?.bold, fontSize: 15, lineHeight: 18 }}>
          {title}
        </Text>
        {meta ? (
          <Text numberOfLines={1} className="mt-0.75" style={{ color: t.muted, fontFamily: t.fonts?.semibold, fontSize: 12.5 }}>
            {meta}
          </Text>
        ) : null}
      </View>
      <Stepper compact min={0} value={batches} onChange={onChangeBatches} label={batchesLabel} />
    </View>
  );
}

export interface PlanSummaryProps {
  summary: string;
  total: string;
  action: string;
  onAction: () => void;
  testID?: string;
}

export function PlanSummary({ summary, total, action, onAction, testID }: PlanSummaryProps) {
  const t = useTheme();
  return (
    <View testID={testID} className="mt-xs gap-3.5 rounded-2xl px-5 py-4.5" style={{ backgroundColor: t.accent2[200] }}>
      <View className="flex-row flex-wrap justify-between gap-sm">
        <Text style={{ color: t.accent2[800], fontFamily: t.fonts?.bold, fontSize: 14 }}>{summary}</Text>
        <Text style={{ color: t.accent2[800], fontFamily: t.fonts?.bold, fontSize: 14 }}>{total}</Text>
      </View>
      <PrimaryButton title={action} onPress={onAction} />
    </View>
  );
}

export interface PlannedMeal {
  id: string;
  title: string;
  slot: string;
  tintKey?: string;
  label: string;
}

export interface PlanDayProps {
  name: string;
  num: number;
  today: boolean;
  meals: readonly PlannedMeal[];
  onMeal: (meal: PlannedMeal) => void;
  addTitle: string;
  addLabel: string;
  onAdd: () => void;
  mealTestID?: string;
  addTestID?: string;
  testID?: string;
}

export function PlanDay({ name, num, today, meals, onMeal, addTitle, addLabel, onAdd, mealTestID, addTestID, testID }: PlanDayProps) {
  const t = useTheme();
  return (
    <View testID={testID} className="flex-row items-stretch gap-3.25">
      <View className="w-[46px] flex-none items-center pt-3.25">
        <Text style={{ color: today ? t.accent[700] : t.text, fontFamily: t.fonts?.display, fontSize: 17 }}>{num}</Text>
        <Text className="mt-0.25 uppercase tracking-[1px]" style={{ color: t.muted, fontFamily: t.fonts?.heavy, fontSize: 11 }}>
          {name}
        </Text>
      </View>
      <View className="min-w-0 flex-1 gap-1.75">
        {meals.map((meal) => {
          const tint = recipeTint(t, meal.tintKey);
          return (
            <Pressable
              key={meal.id}
              testID={mealTestID}
              accessibilityRole="button"
              accessibilityLabel={meal.label}
              onPress={() => onMeal(meal)}
              className="flex-row justify-between gap-2.5 rounded-xl px-3.75 py-2.75"
              style={{ backgroundColor: tint.bg }}
            >
              <Text numberOfLines={1} className="flex-1" style={{ color: tint.fg, fontFamily: t.fonts?.bold, fontSize: 14 }}>
                {meal.title}{" "}
              </Text>
              <Text style={{ color: tint.fg, fontFamily: t.fonts?.bold, fontSize: 12.5 }}>{meal.slot}</Text>
            </Pressable>
          );
        })}
        <Pressable
          testID={addTestID}
          accessibilityRole="button"
          accessibilityLabel={addLabel}
          onPress={onAdd}
          className="flex-row items-center justify-between rounded-xl border-[1.5px] border-dashed px-3.75 py-2.75"
          style={{ borderColor: t.neutral[400] }}
        >
          <Text style={{ color: t.muted, fontFamily: t.fonts?.bold, fontSize: 13.5 }}>{addTitle}</Text>
          <Icon name="plus" size={15} color={t.neutral[600]} width={2.4} />
        </Pressable>
      </View>
    </View>
  );
}

export interface PickableRecipe {
  id: string;
  title: string;
  tintKey?: string;
}

export interface RecipePickerProps {
  recipes: readonly PickableRecipe[];
  onPick: (recipe: PickableRecipe) => void;
  empty: string;
  itemTestID?: string;
  testID?: string;
}

export function RecipePicker({ recipes, onPick, empty, itemTestID, testID }: RecipePickerProps) {
  const t = useTheme();
  return (
    <ScrollView testID={testID} className="max-h-[280px]" showsVerticalScrollIndicator={false}>
      <View className="gap-sm">
        {recipes.map((recipe, index) => (
          <Pressable
            key={recipe.id}
            testID={itemTestID}
            accessibilityRole="button"
            onPress={() => onPick(recipe)}
            className="flex-row items-center gap-3 rounded-2xl py-2.5 pl-2.5 pr-3.5"
            style={{ backgroundColor: t.neutral[100] }}
          >
            <Avatar initial={initialOf(recipe.title)} tint={recipeTint(t, recipe.tintKey, index)} size={40} />
            <Text numberOfLines={1} className="flex-1" style={{ color: t.text, fontFamily: t.fonts?.bold, fontSize: 14.5 }}>
              {recipe.title}
            </Text>
          </Pressable>
        ))}
        {recipes.length === 0 ? <Text style={{ color: t.muted, fontFamily: t.fonts?.body, fontSize: 15 }}>{empty}</Text> : null}
      </View>
    </ScrollView>
  );
}
