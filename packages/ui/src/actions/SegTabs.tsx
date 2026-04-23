import { useRef } from "react";
import { Text, View } from "react-native";

import { useFontScale } from "../fontScale.tsx";
import { useTheme } from "../theme.tsx";
import { Touchable, type HostNode } from "./Touchable.tsx";

export function SegTabs<T extends string>({
  options,
  value,
  onChange,
  labels,
  testID,
}: {
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  labels: Record<T, string>;
  testID?: string;
}) {
  const t = useTheme();
  const large = useFontScale() > 1;
  const tabs = useRef(new Map<T, HostNode | null>());
  const step = (from: T, key: string) => {
    const index = options.indexOf(from);
    const next =
      key === "ArrowRight" || key === "ArrowDown"
        ? options[(index + 1) % options.length]
        : key === "ArrowLeft" || key === "ArrowUp"
          ? options[(index - 1 + options.length) % options.length]
          : key === "Home"
            ? options[0]
            : key === "End"
              ? options[options.length - 1]
              : undefined;
    if (next === undefined) return false;
    onChange(next);
    tabs.current.get(next)?.focus?.();
    return true;
  };
  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      className="flex-row flex-wrap gap-1.5 rounded-full p-1.25"
      style={{ backgroundColor: t.neutral[200], ...(large ? { flexWrap: "nowrap" } : null) }}
    >
      {options.map((option) => {
        const active = option === value;
        return (
          <Touchable
            key={option}
            hostRef={(node) => {
              tabs.current.set(option, node);
            }}
            testID={testID ? `${testID}-${option}` : `segment-${option.toLowerCase()}`}
            role="tab"
            label={labels[option]}
            selected={active}
            focusable={active || (!options.includes(value) && option === options[0])}
            onKeyDown={(event) => {
              if (step(option, event.nativeEvent.key)) event.preventDefault?.();
            }}
            onPress={() => onChange(option)}
            radius={999}
            className="justify-center rounded-full px-2 py-2.25"
            style={{
              flexGrow: 1,
              flexBasis: "auto",
              maxWidth: "100%",
              ...(large ? { flexBasis: 0, flexShrink: 1, minWidth: 0 } : null),
              ...(active ? { backgroundColor: t.neutral[100] } : null),
            }}
          >
            <Text
              numberOfLines={large ? 2 : undefined}
              adjustsFontSizeToFit={large}
              minimumFontScale={0.7}
              className="text-center text-14"
              style={{ color: active ? t.text : t.neutral[700], fontFamily: t.fonts?.bold }}
            >
              {labels[option]}
            </Text>
          </Touchable>
        );
      })}
    </View>
  );
}
