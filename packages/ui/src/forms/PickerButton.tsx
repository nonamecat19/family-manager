import { Text, View } from "react-native";

import { Touchable } from "../actions/Touchable.tsx";
import { Icon, type IconName } from "../icons.tsx";
import { Avatar } from "../data/Avatar.tsx";
import { useTheme } from "../theme.tsx";

const AVATAR = 22;
const PAD = 8;
const GAP = 6;

export interface PickerButtonProps {
  label: string;
  value: string;
  onPress: () => void;
  icon?: IconName;
  avatar?: { name: string; index: number };
}

export function PickerButton({ label, value, onPress, icon, avatar }: PickerButtonProps) {
  const t = useTheme();
  return (
    <View style={{ flex: 1 }}>
      <Text
        style={{
          marginBottom: 6,
          fontSize: 12,
          letterSpacing: 1.2,
          textTransform: "uppercase",
          color: t.neutral[700],
          fontFamily: t.fonts?.bold,
        }}
      >
        {label}
      </Text>
      <View>
        <Touchable
          label={`${label}: ${value}`}
          onPress={onPress}
          radius={t.radius.md}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: GAP,
            minHeight: AVATAR + 2 * PAD,
            paddingVertical: PAD,
            paddingRight: PAD,
            paddingLeft: avatar ? PAD + AVATAR + GAP : PAD,
            borderRadius: t.radius.md,
            borderWidth: 1,
            borderColor: t.neutral[800],
            backgroundColor: t.surface,
          }}
        >
          {icon && !avatar ? <Icon name={icon} size={16} color={t.accent[600]} /> : null}
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, color: t.text, fontFamily: t.fonts?.semibold }}>
            {value}
          </Text>
          <Icon name="caret-down" size={11} color={t.neutral[600]} />
        </Touchable>
        {avatar ? (
          <View
            pointerEvents="none"
            aria-hidden
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ position: "absolute", left: PAD, top: 0, bottom: 0, justifyContent: "center" }}
          >
            <Avatar name={avatar.name} index={avatar.index} size={AVATAR} />
          </View>
        ) : null}
      </View>
    </View>
  );
}
