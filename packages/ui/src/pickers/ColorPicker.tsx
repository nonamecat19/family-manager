import { useEffect, useId, useRef, useState } from "react";
import { Platform, View, type AccessibilityActionEvent, type GestureResponderEvent } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { focusRing } from "../actions/Touchable.tsx";
import { useTheme } from "../theme.tsx";
import { HUE_STOPS, PICKER_BLACK, PICKER_WHITE, hexToHsv, hsvToHex, type Hsv } from "./colorMath.ts";

export interface ColorPickerProps {
  color: string;
  onChange: (color: string) => void;
  hueLabel: string;
  shadeLabel: string;
}

type Key = { nativeEvent: { key: string; shiftKey?: boolean }; preventDefault: () => void };

const clamp = (low: number, high: number, value: number) => Math.max(low, Math.min(high, value));

export function ColorPicker({ color, onChange, hueLabel, shadeLabel }: ColorPickerProps) {
  const theme = useTheme();
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [current, setCurrent] = useState<Hsv>(() => hexToHsv(color));
  const currentRef = useRef(current);
  const [squareWidth, setSquareWidth] = useState(1);
  const [hueWidth, setHueWidth] = useState(1);
  const [focused, setFocused] = useState<"shade" | "hue" | null>(null);

  useEffect(() => {
    if (color !== hsvToHex(currentRef.current.hue, currentRef.current.saturation, currentRef.current.value)) {
      const next = hexToHsv(color);
      currentRef.current = next;
      setCurrent(next);
    }
  }, [color]);

  function update(next: Hsv) {
    currentRef.current = next;
    setCurrent(next);
    onChange(hsvToHex(next.hue, next.saturation, next.value));
  }

  function selectSquare(event: GestureResponderEvent) {
    const saturation = clamp(0, 1, event.nativeEvent.locationX / squareWidth);
    const value = 1 - clamp(0, 1, event.nativeEvent.locationY / squareWidth);
    update({ ...currentRef.current, saturation, value });
  }

  function selectHue(event: GestureResponderEvent) {
    const hue = clamp(0, 359.99, (event.nativeEvent.locationX / hueWidth) * 360);
    update({ ...currentRef.current, hue });
  }

  function nudgeShade(saturation: number, value: number) {
    const now = currentRef.current;
    update({ ...now, saturation: clamp(0, 1, now.saturation + saturation), value: clamp(0, 1, now.value + value) });
  }

  function nudgeHue(by: number) {
    update({ ...currentRef.current, hue: clamp(0, 359, Math.round(currentRef.current.hue) + by) });
  }

  const hueColor = hsvToHex(current.hue, 1, 1);
  const selectedColor = hsvToHex(current.hue, current.saturation, current.value);
  const web = Platform.OS === "web";

  const shadeKeys = (event: Key) => {
    const step = event.nativeEvent.shiftKey ? 0.1 : 0.01;
    const moves: Record<string, () => void> = {
      ArrowRight: () => nudgeShade(step, 0),
      ArrowLeft: () => nudgeShade(-step, 0),
      ArrowUp: () => nudgeShade(0, step),
      ArrowDown: () => nudgeShade(0, -step),
      PageUp: () => nudgeShade(0, 0.1),
      PageDown: () => nudgeShade(0, -0.1),
      Home: () => nudgeShade(-1, 0),
      End: () => nudgeShade(1, 0),
    };
    const move = moves[event.nativeEvent.key];
    if (!move) return;
    event.preventDefault();
    move();
  };

  const hueKeys = (event: Key) => {
    const step = event.nativeEvent.shiftKey ? 10 : 1;
    const moves: Record<string, () => void> = {
      ArrowRight: () => nudgeHue(step),
      ArrowUp: () => nudgeHue(step),
      ArrowLeft: () => nudgeHue(-step),
      ArrowDown: () => nudgeHue(-step),
      PageUp: () => nudgeHue(30),
      PageDown: () => nudgeHue(-30),
      Home: () => nudgeHue(-360),
      End: () => nudgeHue(360),
    };
    const move = moves[event.nativeEvent.key];
    if (!move) return;
    event.preventDefault();
    move();
  };

  const shadeA11y = web
    ? {
        role: "slider" as const,
        tabIndex: 0 as const,
        "aria-label": shadeLabel,
        "aria-valuemin": 0,
        "aria-valuemax": 100,
        "aria-valuenow": Math.round(current.value * 100),
        "aria-valuetext": selectedColor,
        onKeyDown: shadeKeys,
        onFocus: () => setFocused("shade"),
        onBlur: () => setFocused(null),
      }
    : {
        accessible: true,
        accessibilityLabel: shadeLabel,
        accessibilityRole: "adjustable" as const,
        accessibilityValue: { min: 0, max: 100, now: Math.round(current.value * 100), text: selectedColor },
        accessibilityActions: [{ name: "increment" as const }, { name: "decrement" as const }],
        onAccessibilityAction: (event: AccessibilityActionEvent) => nudgeShade(0, event.nativeEvent.actionName === "increment" ? 0.1 : -0.1),
      };

  const hueA11y = web
    ? {
        role: "slider" as const,
        tabIndex: 0 as const,
        "aria-label": hueLabel,
        "aria-valuemin": 0,
        "aria-valuemax": 359,
        "aria-valuenow": Math.round(current.hue),
        "aria-valuetext": selectedColor,
        onKeyDown: hueKeys,
        onFocus: () => setFocused("hue"),
        onBlur: () => setFocused(null),
      }
    : {
        accessible: true,
        accessibilityLabel: hueLabel,
        accessibilityRole: "adjustable" as const,
        accessibilityValue: { min: 0, max: 359, now: Math.round(current.hue), text: selectedColor },
        accessibilityActions: [{ name: "increment" as const }, { name: "decrement" as const }],
        onAccessibilityAction: (event: AccessibilityActionEvent) => nudgeHue(event.nativeEvent.actionName === "increment" ? 10 : -10),
      };

  return (
    <View style={{ gap: 16 }}>
      <View
        {...shadeA11y}
        onLayout={(event) => setSquareWidth(event.nativeEvent.layout.width)}
        style={[{ width: "100%", aspectRatio: 1, borderRadius: theme.radius.md, overflow: "hidden" }, focusRing(theme, focused === "shade")]}
      >
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id={`${id}-saturation`} x1="0%" y1="0%" x2="100%" y2="0%">
              <Stop offset="0" stopColor={PICKER_WHITE} />
              <Stop offset="1" stopColor={hueColor} />
            </LinearGradient>
            <LinearGradient id={`${id}-value`} x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0" stopColor={PICKER_BLACK} stopOpacity="0" />
              <Stop offset="1" stopColor={PICKER_BLACK} stopOpacity="1" />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${id}-saturation)`} />
          <Rect width="100%" height="100%" fill={`url(#${id}-value)`} />
        </Svg>
        <View
          style={{ position: "absolute", left: `${current.saturation * 100}%`, top: `${(1 - current.value) * 100}%`, width: 20, height: 20, borderRadius: theme.radius.md, borderWidth: 2, borderColor: theme.text, backgroundColor: selectedColor, transform: [{ translateX: -10 }, { translateY: -10 }] }}
          pointerEvents="none"
        />
        <View
          style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderGrant={selectSquare}
          onResponderMove={selectSquare}
          onResponderTerminationRequest={() => false}
        />
      </View>
      <View
        {...hueA11y}
        onLayout={(event) => setHueWidth(event.nativeEvent.layout.width)}
        style={[{ width: "100%", height: 32, borderRadius: theme.radius.md, overflow: "hidden" }, focusRing(theme, focused === "hue")]}
      >
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id={`${id}-hue`} x1="0%" y1="0%" x2="100%" y2="0%">
              {HUE_STOPS.map((stop, index) => <Stop key={index} offset={`${(index / (HUE_STOPS.length - 1)) * 100}%`} stopColor={stop} />)}
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${id}-hue)`} />
        </Svg>
        <View
          style={{ position: "absolute", left: `${(current.hue / 360) * 100}%`, top: 0, bottom: 0, width: 5, backgroundColor: theme.surface, borderColor: theme.text, borderWidth: 1, transform: [{ translateX: -2 }] }}
          pointerEvents="none"
        />
        <View
          style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderGrant={selectHue}
          onResponderMove={selectHue}
          onResponderTerminationRequest={() => false}
        />
      </View>
    </View>
  );
}
