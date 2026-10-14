import { Text, View } from "react-native";

import { Display } from "../primitives.tsx";
import { useTheme } from "../theme.tsx";

export interface BootSplashProps {
  title: string;
  label?: string;
  testID?: string;
}

export function BootSplash({ title, label, testID }: BootSplashProps) {
  const t = useTheme();
  return (
    <View testID={testID} className="flex-1 items-center justify-center gap-2.5" style={{ backgroundColor: t.bg }}>
      <Display size={30}>{title}</Display>
      {label ? (
        <Text className="text-13.5" style={{ color: t.muted, fontFamily: t.fonts?.bold }}>
          {label}
        </Text>
      ) : null}
    </View>
  );
}
