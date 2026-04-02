import { Text, View } from "react-native";

import { Icon } from "../icons.tsx";
import { InlineAction } from "../actions/deprecated.tsx";
import { useTheme } from "../theme.tsx";

export interface ItemTaskProps {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
}

export function ItemTask({ label, onPress, disabled = false }: ItemTaskProps) {
  const t = useTheme();
  return (
    <View className="flex-row items-center gap-1.5 pb-xs pl-7">
      {onPress ? (
        <InlineAction label={label} onPress={onPress} disabled={disabled} />
      ) : (
        <>
          <Icon name="check-square" size={12} color={t.neutral[700]} />
          <Text className="text-11.5" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
            {label}
          </Text>
        </>
      )}
    </View>
  );
}
