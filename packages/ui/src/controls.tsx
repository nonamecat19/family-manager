import { Pressable, Text, View } from "react-native";

import { useUiTranslate } from "./labels.tsx";
import { StarIcon } from "./icons.tsx";
import { useTheme } from "./theme.tsx";
import { pressA11y } from "./actions/pressA11y.ts";

export function Tag({ label, tone = "accent" }: { label: string; tone?: "accent" | "accent2" }) {
  const t = useTheme();
  return (
    <View
      className="rounded-full px-2.5 py-0.75"
      style={{ backgroundColor: tone === "accent2" ? t.accent2[100] : t.accentSoft }}
    >
      <Text
        className="text-11"
        style={{ color: tone === "accent2" ? t.accent2[800] : t.accent[800], fontFamily: t.fonts?.semibold }}
      >
        {label}
      </Text>
    </View>
  );
}

export function RatingMark({ rating, size = 13 }: { rating: number; size?: number }) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  if (rating <= 0) return null;
  return (
    <View
      accessible
      accessibilityLabel={tLabel("ui.ratedOutOf5", { rating })}
      className="flex-none flex-row items-center gap-0.75"
    >
      <StarIcon size={size} />
      <Text className="text-13.5" style={{ color: t.accent[700], fontFamily: t.fonts?.heavy }}>
        {rating.toFixed(1)}
      </Text>
    </View>
  );
}

export function StarPicker({
  rating,
  onChange,
  size = 24,
}: {
  rating: number;
  onChange: (rating: number) => void;
  size?: number;
}) {
  const tLabel = useUiTranslate();
  return (
    <View className="flex-row gap-1.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable
          key={n}
          {...pressA11y("button", { selected: n <= rating })}
          accessibilityLabel={tLabel("ui.stars", { count: n })}
          onPress={() => onChange(n === rating ? 0 : n)}
        >
          <StarIcon size={size} filled={n <= rating} />
        </Pressable>
      ))}
    </View>
  );
}
