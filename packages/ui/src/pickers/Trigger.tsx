import { Text, View } from "react-native";

import { Touchable } from "../actions/Touchable.tsx";
import type { FieldA11y } from "../forms/FormField.tsx";
import { inputTreatment } from "../forms/TextField.tsx";
import { Icon, type IconName } from "../icons.tsx";
import { useUiTranslate } from "../labels.tsx";
import { useTheme } from "../theme.tsx";

export interface TriggerProps {
  label: string;
  text: string;
  empty: boolean;
  icon: IconName;
  a11y: FieldA11y;
  invalid: boolean;
  clearable: boolean;
  disabled: boolean;
  expanded?: boolean;
  onPress: () => void;
  onClear: () => void;
  testID?: string;
}

export function Trigger({ label, text, empty, icon, a11y, invalid, clearable, disabled, expanded, onPress, onClear, testID }: TriggerProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const { paddingHorizontal, paddingVertical, ...frame } = inputTreatment(t, invalid);
  return (
    <View style={{ ...frame, flexDirection: "row", alignItems: "center", opacity: disabled ? 0.5 : 1 }}>
      <Touchable
        label={`${label}: ${text}`}
        hint={a11y.accessibilityHint}
        describedBy={a11y["aria-describedby"]}
        invalid={invalid}
        expanded={expanded}
        disabled={disabled}
        onPress={onPress}
        radius={t.radius.sm}
        layer={false}
        testID={testID}
        style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, paddingHorizontal, paddingVertical }}
      >
        <Icon name={icon} size={18} color={t.accent[600]} />
        <Text numberOfLines={1} style={{ flex: 1, fontSize: 15, color: empty ? t.muted : t.text, fontFamily: t.fonts?.body }}>
          {text}
        </Text>
      </Touchable>
      {clearable && !empty ? (
        <Touchable
          label={tLabel("ui.clearValue", { label })}
          onPress={onClear}
          disabled={disabled}
          radius={22}
          testID={testID ? `${testID}-clear` : undefined}
          style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
        >
          <Icon name="x" size={18} color={t.muted} />
        </Touchable>
      ) : null}
    </View>
  );
}
