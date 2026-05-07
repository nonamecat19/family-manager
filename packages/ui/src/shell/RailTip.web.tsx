import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { useTheme } from "../theme.tsx";

const MAX_WIDTH = 320;

let keyboard = false;

if (typeof document !== "undefined") {
  document.addEventListener(
    "keydown",
    (event) => {
      if (!event.metaKey && !event.altKey && !event.ctrlKey) keyboard = true;
    },
    true,
  );
  document.addEventListener(
    "pointerdown",
    () => {
      keyboard = false;
    },
    true,
  );
}

export function RailTip({
  label,
  hovered,
  focused,
}: {
  label: string;
  hovered: boolean;
  focused: boolean;
}) {
  const t = useTheme();
  const wanted = hovered || (focused && keyboard);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (!wanted) {
      setDismissed(false);
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDismissed(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [wanted]);
  if (!wanted || dismissed) return null;
  return (
    <View
      aria-hidden
      pointerEvents="box-none"
      style={{
        position: "absolute",
        top: 0,
        bottom: 0,
        left: "100%",
        width: MAX_WIDTH,
        flexDirection: "row",
        alignItems: "center",
      }}
    >
      <View style={{ flexShrink: 1, paddingLeft: 8 }}>
        <View
          testID="shell-rail-tip"
          style={{
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: t.divider,
            backgroundColor: t.surface,
            shadowColor: t.scrim,
            shadowOpacity: 0.18,
            shadowRadius: 12,
            shadowOffset: { width: 0, height: 4 },
          }}
        >
          <Text
            style={{
              color: t.text,
              fontSize: 13,
              lineHeight: 18,
              fontFamily: t.fonts?.medium,
            }}
          >
            {label}
          </Text>
        </View>
      </View>
    </View>
  );
}
