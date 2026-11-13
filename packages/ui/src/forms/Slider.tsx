import { useRef, useState } from "react";
import { PanResponder, Platform, View, type AccessibilityActionEvent, type LayoutChangeEvent } from "react-native";

import { focusRing } from "../actions/Touchable.tsx";
import { useTheme } from "../theme.tsx";

export interface SliderProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  valueText?: (value: number) => string;
  disabled?: boolean;
  testID?: string;
}

const THUMB = 24;

export function clampToStep(raw: number, min: number, max: number, step: number): number {
  const stepped = Math.round((raw - min) / step) * step + min;
  const bounded = Math.min(max, Math.max(min, stepped));
  return Number(bounded.toFixed(10));
}

export function Slider({
  label,
  value,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  valueText,
  disabled = false,
  testID,
}: SliderProps) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const [focused, setFocused] = useState(false);
  const latest = useRef({ width, min, max, step, onChange, disabled, value });
  latest.current = { width, min, max, step, onChange, disabled, value };
  const origin = useRef(0);

  const valueAt = (x: number) => {
    const { width: span, min: low, max: high, step: unit } = latest.current;
    const usable = Math.max(1, span - THUMB);
    return clampToStep(low + ((x - THUMB / 2) / usable) * (high - low), low, high, unit);
  };

  const emit = (next: number) => {
    if (latest.current.disabled) return;
    if (next !== latest.current.value) latest.current.onChange(next);
  };

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !latest.current.disabled,
      onMoveShouldSetPanResponder: () => !latest.current.disabled,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        origin.current = event.nativeEvent.locationX;
        emit(valueAt(origin.current));
      },
      onPanResponderMove: (_event, gesture) => emit(valueAt(origin.current + gesture.dx)),
    }),
  ).current;

  const nudge = (direction: number, big = false) => {
    const amount = big ? Math.max(step, (max - min) / 10) : step;
    emit(clampToStep(value + direction * amount, min, max, step));
  };

  const fraction = max > min ? (value - min) / (max - min) : 0;
  const offset = Math.max(0, width - THUMB) * fraction;
  const spoken = valueText ? valueText(value) : String(value);
  const web = Platform.OS === "web";
  const webProps = web
    ? {
        role: "slider" as const,
        tabIndex: (disabled ? -1 : 0) as 0 | -1,
        "aria-valuemin": min,
        "aria-valuemax": max,
        "aria-valuenow": value,
        "aria-valuetext": spoken,
        "aria-disabled": disabled,
        onKeyDown: (event: { nativeEvent: { key: string }; preventDefault: () => void }) => {
          if (disabled) return;
          const key = event.nativeEvent.key;
          const moves: Record<string, () => void> = {
            ArrowRight: () => nudge(1),
            ArrowUp: () => nudge(1),
            ArrowLeft: () => nudge(-1),
            ArrowDown: () => nudge(-1),
            PageUp: () => nudge(1, true),
            PageDown: () => nudge(-1, true),
            Home: () => emit(min),
            End: () => emit(max),
          };
          const move = moves[key];
          if (!move) return;
          event.preventDefault();
          move();
        },
        onFocus: () => setFocused(true),
        onBlur: () => setFocused(false),
      }
    : {
        accessible: true,
        accessibilityRole: "adjustable" as const,
        accessibilityValue: { min, max, now: value, text: spoken },
        accessibilityState: { disabled },
        accessibilityActions: [{ name: "increment" as const }, { name: "decrement" as const }],
        onAccessibilityAction: (event: AccessibilityActionEvent) => nudge(event.nativeEvent.actionName === "increment" ? 1 : -1),
      };

  return (
    <View
      testID={testID}
      accessibilityLabel={label}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
      {...responder.panHandlers}
      {...webProps}
      style={[
        { height: 44, justifyContent: "center", opacity: disabled ? 0.5 : 1, borderRadius: THUMB / 2 },
        focusRing(t, focused),
      ]}
    >
      <View pointerEvents="none" style={{ height: 4, marginHorizontal: THUMB / 2, borderRadius: 2, backgroundColor: t.neutral[600] }}>
        <View style={{ width: `${fraction * 100}%`, height: 4, borderRadius: 2, backgroundColor: t.accent.DEFAULT }} />
      </View>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: offset,
          width: THUMB,
          height: THUMB,
          borderRadius: THUMB / 2,
          backgroundColor: t.accent.DEFAULT,
          borderWidth: 3,
          borderColor: t.surface,
        }}
      />
    </View>
  );
}
