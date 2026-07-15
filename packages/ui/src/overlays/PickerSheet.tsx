import { useRef } from "react";
import { Platform, Text, View } from "react-native";

import { Touchable, type HostNode } from "../actions/Touchable.tsx";
import { Icon } from "../icons.tsx";
import { useTheme } from "../theme.tsx";
import { Sheet } from "./Sheet.tsx";

export interface PickerOption<T extends string> {
  value: T;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface PickerSheetProps<T extends string> {
  visible: boolean;
  title: string;
  options: readonly PickerOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  onClose: () => void;
  testID?: string;
}

const STEPS: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

export function PickerSheet<T extends string>({ visible, title, options, value, onChange, onClose, testID }: PickerSheetProps<T>) {
  const t = useTheme();
  const nodes = useRef<(HostNode | null)[]>([]);
  const enabled = options.map((option, index) => (option.disabled ? -1 : index)).filter((index) => index >= 0);
  const focusable = value !== null && options.some((option) => option.value === value && !option.disabled) ? value : options[enabled[0] ?? -1]?.value;
  const move = (from: number, key: string) => {
    const step = STEPS[key];
    if (step === undefined || enabled.length === 0) return false;
    const at = enabled.indexOf(from);
    const next = enabled[(at + step + enabled.length) % enabled.length]!;
    nodes.current[next]?.focus?.();
    return true;
  };
  const choose = (next: T) => {
    onChange(next);
    onClose();
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={title} scroll testID={testID}>
      <View role="radiogroup" aria-label={Platform.OS === "web" ? title : undefined} accessibilityLabel={title} style={{ gap: 2 }}>
        {options.map((option, index) => {
          const selected = option.value === value;
          return (
            <Touchable
              key={option.value}
              hostRef={(node) => {
                nodes.current[index] = node;
              }}
              testID={testID ? `${testID}-${option.value}` : undefined}
              role="radio"
              checked={selected}
              disabled={option.disabled}
              focusable={option.value === focusable}
              onKeyDown={(event) => {
                if (move(index, event.nativeEvent.key)) event.preventDefault?.();
              }}
              onPress={() => choose(option.value)}
              radius={t.radius.sm}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                minHeight: 52,
                paddingHorizontal: 12,
                paddingVertical: 8,
                backgroundColor: selected ? t.accentSoft : undefined,
                opacity: option.disabled ? 0.4 : 1,
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: t.text, fontSize: 15, fontFamily: t.fonts?.semibold, fontWeight: "600" }}>{option.label}</Text>
                {option.description ? (
                  <Text style={{ color: t.muted, fontSize: 13, fontFamily: t.fonts?.body }}>{option.description}</Text>
                ) : null}
              </View>
              {selected ? <Icon name="check" size={16} color={t.accent[700]} /> : null}
            </Touchable>
          );
        })}
      </View>
    </Sheet>
  );
}
