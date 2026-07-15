import { useRef, type ReactNode } from "react";
import { Text, View } from "react-native";

import { Touchable } from "../actions/Touchable.tsx";
import { Icon, type IconName } from "../icons.tsx";
import { useUiTranslate } from "../labels.tsx";
import { useTheme } from "../theme.tsx";
import { Sheet } from "./Sheet.tsx";

export interface ActionSheetItem {
  key: string;
  label: string;
  onPress: () => void;
  icon?: IconName;
  tone?: "default" | "danger";
  selected?: boolean;
  disabled?: boolean;
}

export interface ActionSheetProps {
  visible: boolean;
  title: string;
  actions: readonly ActionSheetItem[];
  onClose: () => void;
  children?: ReactNode;
  cancelLabel?: string;
  testID?: string;
}

export function ActionSheet({ visible, title, actions, onClose, children, cancelLabel, testID }: ActionSheetProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const pending = useRef<(() => void) | null>(null);
  const settle = () => {
    const run = pending.current;
    pending.current = null;
    run?.();
  };
  return (
    <Sheet visible={visible} onClose={onClose} onDismissed={settle} title={title} testID={testID}>
      {children}
      <View style={{ gap: 2 }}>
        {actions.map((action) => {
          const ink = action.tone === "danger" ? t.danger : t.text;
          return (
            <Touchable
              key={action.key}
              testID={testID ? `${testID}-${action.key}` : undefined}
              label={action.label}
              selected={action.selected}
              disabled={action.disabled}
              onPress={() => {
                pending.current = action.onPress;
                onClose();
              }}
              radius={t.radius.sm}
              style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingHorizontal: 12, opacity: action.disabled ? 0.4 : 1 }}
            >
              {action.icon ? <Icon name={action.icon} size={18} color={action.tone === "danger" ? t.danger : t.accent[700]} /> : null}
              <Text style={{ flex: 1, color: ink, fontSize: 15, fontFamily: t.fonts?.semibold, fontWeight: "600" }}>{action.label}</Text>
              {action.selected ? <Icon name="check" size={16} color={t.accent[700]} /> : null}
            </Touchable>
          );
        })}
        <Touchable
          testID={testID ? `${testID}-cancel` : undefined}
          label={cancelLabel ?? tLabel("common.cancel")}
          onPress={onClose}
          radius={t.radius.sm}
          style={{ alignItems: "center", justifyContent: "center", minHeight: 48, marginTop: 4 }}
        >
          <Text style={{ color: t.muted, fontSize: 14, fontFamily: t.fonts?.semibold, fontWeight: "600" }}>
            {cancelLabel ?? tLabel("common.cancel")}
          </Text>
        </Touchable>
      </View>
    </Sheet>
  );
}
