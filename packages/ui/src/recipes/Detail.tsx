import { Image, Text, View } from "react-native";

import { alpha } from "@fm/theme";

import { RoundButton } from "../actions/IconButton.tsx";
import { ClockIcon, HeartIcon, Icon, StarIcon } from "../icons.tsx";
import { NutritionFacts, type NutritionFactsProps } from "../surfaces/Nutrition.tsx";
import { Tag } from "../surfaces/Tag.tsx";
import { initialOf } from "../tokens.ts";
import { useTheme } from "../theme.tsx";
import { recipeTint } from "./tint.ts";

export interface RecipeHeroProps {
  title: string;
  imageUrl?: string;
  tintKey?: string;
  backLabel: string;
  onBack: () => void;
  editLabel: string;
  onEdit: () => void;
  favorite: boolean;
  favoriteLabel: string;
  onFavorite: () => void;
  backTestID?: string;
  favoriteTestID?: string;
  testID?: string;
}

export function RecipeHero({
  title,
  imageUrl,
  tintKey,
  backLabel,
  onBack,
  editLabel,
  onEdit,
  favorite,
  favoriteLabel,
  onFavorite,
  backTestID,
  favoriteTestID,
  testID,
}: RecipeHeroProps) {
  const t = useTheme();
  const tint = recipeTint(t, tintKey);
  return (
    <View testID={testID} className="rounded-b-3xl px-5.5 pb-lg pt-14" style={{ backgroundColor: tint.bg }}>
      <View className="flex-row justify-between">
        <RoundButton testID={backTestID} icon="back" label={backLabel} onPress={onBack} tone="translucent" />
        <View className="flex-row gap-2.5">
          <RoundButton label={editLabel} onPress={onEdit} tone="translucent">
            <Icon name="pencil" size={19} color={t.accent[700]} />
          </RoundButton>
          <RoundButton testID={favoriteTestID} label={favoriteLabel} onPress={onFavorite} tone="translucent">
            <HeartIcon filled={favorite} />
          </RoundButton>
        </View>
      </View>
      <View className="mb-0.5 mt-0.5 items-center">
        {imageUrl ? (
          <Image source={{ uri: imageUrl }} style={{ width: 244, height: 244 }} resizeMode="contain" />
        ) : (
          <View className="h-[244px] w-[244px] items-center justify-center rounded-full" style={{ backgroundColor: alpha(t.neutral[100], 0.5) }}>
            <Text style={{ color: tint.fg, fontFamily: t.fonts?.display, fontSize: 80 }}>{initialOf(title)}</Text>
          </View>
        )}
      </View>
    </View>
  );
}

export interface RecipeTag {
  label: string;
  tone?: "accent" | "accent2";
}

export interface RecipeSummaryProps {
  title: string;
  tags?: readonly RecipeTag[];
  time?: string;
  rating: string;
  description?: string;
  nutrition?: Omit<NutritionFactsProps, "testID">;
  testID?: string;
}

export function RecipeSummary({ title, tags = [], time, rating, description, nutrition, testID }: RecipeSummaryProps) {
  const t = useTheme();
  return (
    <View testID={testID}>
      {tags.length > 0 ? (
        <View className="mb-2.5 flex-row flex-wrap gap-1.75">
          {tags.map((tag) => (
            <Tag key={`${tag.tone ?? "accent"}:${tag.label}`} label={tag.label} tone={tag.tone} />
          ))}
        </View>
      ) : null}
      <Text accessibilityRole="header" style={{ color: t.text, fontFamily: t.fonts?.display, fontSize: 29, lineHeight: 29 * 1.12 }}>
        {title}
      </Text>
      <View className="mt-2.75 flex-row flex-wrap items-center gap-3.5">
        {time ? (
          <View className="flex-row items-center gap-1.25">
            <ClockIcon />
            <Text style={{ color: t.neutral[700], fontFamily: t.fonts?.bold, fontSize: 13.5 }}>{time}</Text>
          </View>
        ) : null}
        <View className="flex-row items-center gap-1.25">
          <StarIcon size={15} />
          <Text style={{ color: t.accent[700], fontFamily: t.fonts?.bold, fontSize: 13.5 }}>{rating}</Text>
        </View>
      </View>
      {description ? (
        <Text className="mt-2.5" style={{ color: t.neutral[700], fontFamily: t.fonts?.body, fontSize: 15, lineHeight: 22 }}>
          {description}
        </Text>
      ) : null}
      {nutrition && (nutrition.kcal > 0 || nutrition.proteinG > 0 || nutrition.fatG > 0 || nutrition.carbsG > 0) ? (
        <View className="mt-3.5">
          <NutritionFacts {...nutrition} />
        </View>
      ) : null}
    </View>
  );
}

export interface IngredientLine {
  name: string;
  amount: string;
}

export interface IngredientListProps {
  items: readonly IngredientLine[];
  empty: string;
  testID?: string;
}

export function IngredientList({ items, empty, testID }: IngredientListProps) {
  const t = useTheme();
  if (items.length === 0) {
    return (
      <Text testID={testID} style={{ color: t.muted, fontFamily: t.fonts?.body, fontSize: 15 }}>
        {empty}
      </Text>
    );
  }
  return (
    <View testID={testID}>
      {items.map((item, i) => (
        <View
          key={`${item.name}-${i}`}
          className="flex-row items-baseline justify-between gap-3 border-b py-2.75"
          style={{ borderColor: t.divider }}
        >
          <Text className="flex-shrink" style={{ color: t.text, fontFamily: t.fonts?.semibold, fontSize: 15.5 }}>
            {item.name}
          </Text>
          <Text style={{ color: t.accent[700], fontFamily: t.fonts?.heavy, fontSize: 14 }}>{item.amount}</Text>
        </View>
      ))}
    </View>
  );
}

export interface StepLine {
  position: number;
  instruction: string;
  duration?: string;
}

export interface StepListProps {
  steps: readonly StepLine[];
  empty: string;
  testID?: string;
}

export function StepList({ steps, empty, testID }: StepListProps) {
  const t = useTheme();
  if (steps.length === 0) {
    return (
      <Text testID={testID} style={{ color: t.muted, fontFamily: t.fonts?.body, fontSize: 15 }}>
        {empty}
      </Text>
    );
  }
  return (
    <View testID={testID} className="gap-3.5">
      {steps.map((step, i) => (
        <View key={i} className="flex-row gap-3.5">
          <View className="h-[30px] w-[30px] flex-none items-center justify-center rounded-full" style={{ backgroundColor: t.accent2[300] }}>
            <Text style={{ color: t.accent2[900], fontFamily: t.fonts?.display, fontSize: 14 }}>{step.position}</Text>
          </View>
          <View className="flex-1 pt-0.75">
            <Text style={{ color: t.text, fontFamily: t.fonts?.body, fontSize: 15.5, lineHeight: 22 }}>{step.instruction}</Text>
            {step.duration ? (
              <Text className="mt-xs" style={{ color: t.muted, fontFamily: t.fonts?.bold, fontSize: 12.5 }}>
                {step.duration}
              </Text>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

export interface MarginNoteProps {
  kicker: string;
  body: string;
  testID?: string;
}

export function MarginNote({ kicker, body, testID }: MarginNoteProps) {
  const t = useTheme();
  return (
    <View testID={testID} className="rounded-2xl px-4.5 py-lg" style={{ backgroundColor: t.accent2[100] }}>
      <Text className="uppercase tracking-[1.2px]" style={{ color: t.neutral[700], fontFamily: t.fonts?.bold, fontSize: 12 }}>
        {kicker}
      </Text>
      <Text className="mt-1.75" style={{ color: t.text, fontFamily: t.fonts?.body, fontSize: 15, lineHeight: 22 }}>
        {body}
      </Text>
    </View>
  );
}
