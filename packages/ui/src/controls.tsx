import { Pressable, Text, View } from "react-native";

import { useUiTranslate } from "./labels.tsx";
import { StarIcon } from "./icons.tsx";
import { useTheme } from "./theme.tsx";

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

export function Stepper({
  value,
  onChange,
  label,
  min = 1,
  max = 20,
  compact = false,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  min?: number;
  max?: number;
  compact?: boolean;
}) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const size = compact ? "h-[26px] w-[26px]" : "h-[28px] w-[28px]";
  return (
    <View
      className={`flex-none flex-row items-center rounded-full ${compact ? "gap-2.75 p-1.25" : "gap-3.5 px-sm py-1.5"}`}
      style={{ backgroundColor: compact ? t.bg : t.neutral[100] }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tLabel("ui.decrease", { label })}
        onPress={() => onChange(Math.max(min, value - 1))}
        className={`${size} items-center justify-center rounded-full`}
        style={{ backgroundColor: t.neutral[200] }}
      >
        <Text style={{ color: t.text, fontFamily: t.fonts?.heavy }}>
          −
        </Text>
      </Pressable>
      <Text
        className="min-w-[22px] text-center text-15"
        style={{ color: t.text, fontFamily: t.fonts?.heavy }}
      >
        ×{value}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tLabel("ui.increase", { label })}
        onPress={() => onChange(Math.min(max, value + 1))}
        className={`${size} items-center justify-center rounded-full`}
        style={{ backgroundColor: t.accent.DEFAULT }}
      >
        <Text style={{ color: t.accentFg, fontFamily: t.fonts?.heavy }}>
          +
        </Text>
      </Pressable>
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
          accessibilityRole="button"
          accessibilityLabel={tLabel("ui.stars", { count: n })}
          accessibilityState={{ selected: n <= rating }}
          onPress={() => onChange(n === rating ? 0 : n)}
        >
          <StarIcon size={size} filled={n <= rating} />
        </Pressable>
      ))}
    </View>
  );
}
