import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { RoundButton } from "../actions/IconButton.tsx";
import { FitText } from "../data/FitText.tsx";
import { useUiTranslate } from "../labels.tsx";
import { useTheme } from "../theme.tsx";

export interface ScreenHeaderProps {
  title: string;
  onBack?: () => void;
  backLabel?: string;
  size?: number;
  kicker?: string;
  actions?: ReactNode;
  testID?: string;
}

export function ScreenHeader({ title, onBack, backLabel, size = 28, kicker, actions, testID }: ScreenHeaderProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  return (
    <View testID={testID} className="flex-row items-center gap-3">
      {onBack ? <RoundButton icon="back" label={backLabel ?? tLabel("common.back")} onPress={onBack} /> : null}
      <View className="min-w-0 flex-1">
        {kicker ? (
          <Text className="mb-0.5 text-13" style={{ color: t.muted, fontFamily: t.fonts?.bold }}>
            {kicker}
          </Text>
        ) : null}
        <FitText wrap minScale={0.7} size={size} font={{ color: t.text, fontFamily: t.fonts?.display, lineHeight: size * 1.12 }}>
          {title}
        </FitText>
      </View>
      {actions ? <View className="flex-row items-center gap-sm">{actions}</View> : null}
    </View>
  );
}
