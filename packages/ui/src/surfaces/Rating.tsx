import { Pressable, Text, View } from "react-native";

import { pressA11y } from "../actions/pressA11y.ts";
import { StarIcon } from "../icons.tsx";
import { useUiTranslate } from "../labels.tsx";
import { useTheme } from "../theme.tsx";

export interface RatingMarkProps {
  rating: number;
  size?: number;
  testID?: string;
}

export function RatingMark({ rating, size = 13, testID }: RatingMarkProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  if (rating <= 0) return null;
  return (
    <View testID={testID} accessible accessibilityLabel={tLabel("ui.ratedOutOf5", { rating })} className="flex-none flex-row items-center gap-0.75">
      <StarIcon size={size} />
      <Text className="text-13.5" style={{ color: t.accent[700], fontFamily: t.fonts?.heavy }}>
        {rating.toFixed(1)}
      </Text>
    </View>
  );
}

export interface StarPickerProps {
  rating: number;
  onChange: (rating: number) => void;
  size?: number;
  testID?: string;
}

export function StarPicker({ rating, onChange, size = 24, testID }: StarPickerProps) {
  const tLabel = useUiTranslate();
  return (
    <View testID={testID} className="flex-row gap-1.5">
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
