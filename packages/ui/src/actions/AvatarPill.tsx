import { Text, View } from "react-native";

import { Avatar } from "../data/Avatar.tsx";
import { useTheme } from "../theme.tsx";
import { Touchable } from "./Touchable.tsx";

const AVATAR = 22;
const INSET = 5;
const GAP = 6;

export function AvatarPill({
  label,
  selected,
  onPress,
  avatar,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  avatar?: { name: string; index: number };
  testID?: string;
}) {
  const t = useTheme();
  return (
    <View style={{ flexShrink: 0 }}>
      <Touchable
        testID={testID}
        label={label}
        pressed={selected}
        onPress={onPress}
        radius={999}
        style={{
          borderRadius: 999,
          paddingVertical: INSET,
          paddingLeft: avatar ? INSET + AVATAR + GAP : INSET + 3 + GAP,
          paddingRight: 11,
          minHeight: AVATAR + 2 * INSET,
          justifyContent: "center",
          backgroundColor: selected ? t.accent.DEFAULT : t.surface,
          borderWidth: selected ? 0 : 1,
          borderColor: t.divider,
        }}
      >
        <Text style={{ fontSize: 12, color: selected ? t.accentFg : t.neutral[700], fontFamily: t.fonts?.semibold }}>
          {label}
        </Text>
      </Touchable>
      {avatar ? (
        <View
          pointerEvents="none"
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ position: "absolute", left: INSET, top: 0, bottom: 0, justifyContent: "center" }}
        >
          <Avatar name={avatar.name} index={avatar.index} size={AVATAR} />
        </View>
      ) : null}
    </View>
  );
}
