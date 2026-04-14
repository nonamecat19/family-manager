import { Image, Pressable, Text, View } from "react-native";

import { alpha } from "@fm/theme";

import { Avatar, BADGE_TEXT_MAX_SCALE } from "../data/Avatar.tsx";
import { RatingMark } from "../surfaces/Rating.tsx";
import { initialOf } from "../tokens.ts";
import { useTheme } from "../theme.tsx";
import { recipeTint } from "./tint.ts";

export interface RecipeCardProps {
  title: string;
  imageUrl?: string;
  tintKey?: string;
  index?: number;
  meta?: string;
  rating?: number;
  width?: "fixed" | "fill";
  onPress: () => void;
  testID?: string;
}

export function RecipeCard({ title, imageUrl, tintKey, index = 0, meta, rating = 0, width = "fixed", onPress, testID }: RecipeCardProps) {
  const t = useTheme();
  const tint = recipeTint(t, tintKey, index);
  const fixed = width === "fixed";
  const picture = fixed ? 104 : 88;
  const photo = fixed ? 92 : 76;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      className={`rounded-2xl p-3.5 shadow-card ${fixed ? "w-[158px] flex-none" : "flex-1 basis-[45%]"}`}
      style={{ backgroundColor: t.neutral[100] }}
    >
      <View className="items-center justify-center overflow-hidden rounded-xl" style={{ height: picture, backgroundColor: tint.bg }}>
        {imageUrl ? (
          <Image source={{ uri: imageUrl }} style={{ width: photo, height: photo }} resizeMode="contain" />
        ) : (
          <Text style={{ color: tint.fg, fontFamily: t.fonts?.display, fontSize: fixed ? 32 : 26 }}>{initialOf(title)}</Text>
        )}
      </View>
      <Text
        className={fixed ? "mt-2.75" : "mt-2.5"}
        numberOfLines={2}
        style={{ color: t.text, fontFamily: t.fonts?.display, fontSize: fixed ? 15.5 : 15, lineHeight: fixed ? 18 : 17 }}
      >
        {title}
      </Text>
      <View className={`flex-row items-center gap-sm ${fixed ? "mt-1.75" : "mt-1.25"}`}>
        {meta ? (
          <Text numberOfLines={1} style={{ color: t.neutral[700], fontFamily: t.fonts?.bold, fontSize: 12.5 }}>
            {meta}
          </Text>
        ) : null}
        <RatingMark rating={rating} size={12} />
      </View>
    </Pressable>
  );
}

export interface RecipeRowProps {
  title: string;
  imageUrl?: string;
  tintKey?: string;
  index?: number;
  meta?: readonly string[];
  rating?: number;
  variant?: "list" | "compact";
  onPress: () => void;
  testID?: string;
}

export function RecipeRow({ title, imageUrl, tintKey, index = 0, meta = [], rating = 0, variant = "list", onPress, testID }: RecipeRowProps) {
  const t = useTheme();
  const tint = recipeTint(t, tintKey, index);
  const parts = meta.filter((part) => part !== "");
  const list = variant === "list";
  const size = list ? 62 : 52;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      className={`flex-row items-center gap-3.5 rounded-2xl py-3 pl-3 pr-lg ${list ? "shadow-card" : ""}`}
      style={{ backgroundColor: t.neutral[100] }}
    >
      {list && imageUrl ? (
        <Image
          source={{ uri: imageUrl }}
          style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: tint.bg, flexShrink: 0 }}
          resizeMode="contain"
        />
      ) : (
        <Avatar initial={initialOf(title)} tint={tint} size={size} />
      )}
      <View className="min-w-0 flex-1">
        <Text
          numberOfLines={list ? 2 : 1}
          style={
            list
              ? { color: t.text, fontFamily: t.fonts?.display, fontSize: 16, lineHeight: 18 }
              : { color: t.text, fontFamily: t.fonts?.bold, fontSize: 15.5 }
          }
        >
          {title}
        </Text>
        {parts.length > 0 ? (
          list ? (
            <View className="mt-1.5 flex-row flex-wrap items-center gap-1.75">
              {parts.map((part, i) => (
                <Text key={`${i}:${part}`} style={{ color: t.neutral[700], fontFamily: t.fonts?.bold, fontSize: 12.5 }}>
                  {part}
                </Text>
              ))}
            </View>
          ) : (
            <Text numberOfLines={1} className="mt-0.75" style={{ color: t.muted, fontFamily: t.fonts?.semibold, fontSize: 12.5 }}>
              {parts.join(" · ")}
            </Text>
          )
        ) : null}
      </View>
      {list ? <RatingMark rating={rating} /> : null}
    </Pressable>
  );
}

export interface CategoryCardProps {
  name: string;
  count: string;
  index?: number;
  onPress: () => void;
  testID?: string;
}

export function CategoryCard({ name, count, index = 0, onPress, testID }: CategoryCardProps) {
  const t = useTheme();
  const tint = recipeTint(t, name, index);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      className="min-h-[100px] flex-1 basis-[45%] justify-between gap-xl rounded-2xl px-lg pb-4.25 pt-3.75"
      style={{ backgroundColor: tint.bg }}
    >
      <View className="h-[32px] w-[32px] items-center justify-center rounded-full" style={{ backgroundColor: alpha(t.surface, 0.6) }}>
        <Text maxFontSizeMultiplier={BADGE_TEXT_MAX_SCALE} style={{ color: tint.fg, fontFamily: t.fonts?.display, fontSize: 14 }}>
          {initialOf(name)}
        </Text>
      </View>
      <View>
        <Text style={{ color: tint.fg, fontFamily: t.fonts?.display, fontSize: 18, lineHeight: 20 }}>{name}</Text>
        <Text className="mt-0.75" style={{ color: tint.fg, fontFamily: t.fonts?.bold, fontSize: 12.5 }}>
          {count}
        </Text>
      </View>
    </Pressable>
  );
}
