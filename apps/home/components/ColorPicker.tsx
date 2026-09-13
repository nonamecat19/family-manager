import { useI18n } from "./i18n/index.ts";
import { HUE_STOPS, PICKER_BLACK, PICKER_WHITE, hexToHsv, hsvToHex } from "../lib/colors.ts";
import { useTheme } from "@fm/ui/core";
import { useEffect, useRef, useState } from "react";
import { View, type GestureResponderEvent } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

interface Hsv {
  hue: number;
  saturation: number;
  value: number;
}

export function ColorPicker({ color, onChange }: { color: string; onChange: (color: string) => void }) {
  const theme = useTheme();
  const { t } = useI18n();
  const [current, setCurrent] = useState<Hsv>(() => hexToHsv(color));
  const currentRef = useRef(current);
  const [squareWidth, setSquareWidth] = useState(1);
  const [hueWidth, setHueWidth] = useState(1);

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
    const saturation = Math.max(0, Math.min(1, event.nativeEvent.locationX / squareWidth));
    const value = 1 - Math.max(0, Math.min(1, event.nativeEvent.locationY / squareWidth));
    update({ ...currentRef.current, saturation, value });
  }

  function selectHue(event: GestureResponderEvent) {
    const hue = Math.max(0, Math.min(359.99, event.nativeEvent.locationX / hueWidth * 360));
    update({ ...currentRef.current, hue });
  }

  const hueColor = hsvToHex(current.hue, 1, 1);
  const selectedColor = hsvToHex(current.hue, current.saturation, current.value);

  return (
    <View className="gap-4">
      <View
        accessibilityLabel={t("color.shade")}
        onLayout={(event) => setSquareWidth(event.nativeEvent.layout.width)}
        style={{ width: "100%", aspectRatio: 1, borderRadius: theme.radius.md, overflow: "hidden" }}
      >
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="saturation" x1="0%" y1="0%" x2="100%" y2="0%">
              <Stop offset="0" stopColor={PICKER_WHITE} />
              <Stop offset="1" stopColor={hueColor} />
            </LinearGradient>
            <LinearGradient id="value" x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0" stopColor={PICKER_BLACK} stopOpacity="0" />
              <Stop offset="1" stopColor={PICKER_BLACK} stopOpacity="1" />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#saturation)" />
          <Rect width="100%" height="100%" fill="url(#value)" />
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
        accessibilityLabel={t("color.hue")}
        onLayout={(event) => setHueWidth(event.nativeEvent.layout.width)}
        style={{ width: "100%", height: 32, borderRadius: theme.radius.md, overflow: "hidden" }}
      >
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="hue" x1="0%" y1="0%" x2="100%" y2="0%">
              {HUE_STOPS.map((stop, index) => <Stop key={index} offset={`${index / (HUE_STOPS.length - 1) * 100}%`} stopColor={stop} />)}
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#hue)" />
        </Svg>
        <View
          style={{ position: "absolute", left: `${current.hue / 360 * 100}%`, top: 0, bottom: 0, width: 5, backgroundColor: theme.surface, borderColor: theme.text, borderWidth: 1, transform: [{ translateX: -2 }] }}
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
