import { Modal, Pressable, ScrollView, Text, View } from "react-native";

import { IconButton } from "../actions/IconButton.tsx";
import { Touchable } from "../actions/Touchable.tsx";
import { dialogName } from "../dialogName.ts";
import { Icon, type IconName } from "../icons.tsx";
import { useTheme } from "../theme.tsx";

export interface PaneToggleProps {
  icon: IconName;
  label: string;
  active: boolean;
  onPress: () => void;
  hint?: string;
  testID?: string;
}

export function PaneToggle({ icon, label, active, onPress, hint, testID }: PaneToggleProps) {
  const t = useTheme();
  return (
    <Touchable
      label={label}
      hint={hint}
      pressed={active}
      radius={12}
      minSlop={8}
      testID={testID}
      onPress={onPress}
      className="h-9 w-9 flex-none items-center justify-center rounded-xl"
      style={active ? { backgroundColor: t.accent[100] } : undefined}
    >
      <Icon name={icon} size={16} weight={active ? "fill" : "regular"} color={active ? t.accent[800] : t.neutral[700]} />
    </Touchable>
  );
}

export interface ShortcutItem {
  label: string;
  keys: string;
}

export interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

export interface ShortcutListProps {
  visible: boolean;
  title: string;
  closeLabel: string;
  groups: ShortcutGroup[];
  onClose: () => void;
}

export function ShortcutList({ visible, title, closeLabel, groups, onClose }: ShortcutListProps) {
  const t = useTheme();
  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} {...dialogName(title)}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={closeLabel}
        onPress={onClose}
        className="absolute inset-0"
        style={{ backgroundColor: t.scrim }}
      />
      <View className="flex-1 items-center justify-center px-xl" pointerEvents="box-none">
        <View className="max-h-[80%] w-full max-w-[440px] gap-sm rounded-2xl px-lg py-lg" style={{ backgroundColor: t.surface }}>
          <View className="flex-row items-center gap-sm">
            <Text accessibilityRole="header" className="flex-1 text-16" style={{ color: t.text, fontFamily: t.fonts?.semibold }}>
              {title}
            </Text>
            <IconButton icon="x" label={closeLabel} size={16} color={t.neutral[700]} onPress={onClose} />
          </View>
          <ScrollView contentContainerStyle={{ gap: 14 }}>
            {groups.map((group) => (
              <View key={group.title} className="gap-xs">
                <Text
                  accessibilityRole="header"
                  className="text-10 uppercase"
                  style={{ color: t.neutral[700], fontFamily: t.fonts?.semibold, letterSpacing: 1 }}
                >
                  {group.title}
                </Text>
                {group.items.map((item) => (
                  <View key={item.label} accessible accessibilityLabel={`${item.label}, ${item.keys}`} className="flex-row items-center gap-sm py-xs">
                    <Text className="flex-1 text-13" style={{ color: t.text, fontFamily: t.fonts?.body }}>
                      {item.label}
                    </Text>
                    <View
                      className="rounded-md border px-1.5 py-0.5"
                      style={{ borderColor: t.neutral[300], backgroundColor: t.neutral[100] }}
                    >
                      <Text className="text-11" style={{ color: t.neutral[700], fontFamily: t.fonts?.medium }}>
                        {item.keys}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
