import { Text } from "react-native";

import { Icon, type IconName } from "../icons.tsx";
import { useTheme } from "../theme.tsx";
import { Touchable } from "./Touchable.tsx";

export interface FabProps {
  label: string;
  onPress: () => void;
  icon?: IconName;
  disabled?: boolean;
  testID?: string;
}

export function Fab({ label, onPress, icon = "plus", disabled = false, testID }: FabProps) {
  const t = useTheme();
  return (
    <Touchable
      testID={testID}
      label={label}
      onPress={onPress}
      disabled={disabled}
      radius={999}
      className={`absolute bottom-6 right-6 flex-row items-center gap-2 rounded-full px-5 py-3.5 shadow-lg ${disabled ? "opacity-50" : ""}`}
      style={{ backgroundColor: t.accent.DEFAULT }}
    >
      {icon && <Icon name={icon} size={20} color={t.accentFg} />}
      <Text className="text-15.5" style={{ color: t.accentFg, fontFamily: t.fonts?.heavy }}>
        {label}
      </Text>
    </Touchable>
  );
}
