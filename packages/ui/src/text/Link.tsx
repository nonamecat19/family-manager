import { Platform, Pressable, Text as NativeText } from "react-native";

import { size } from "@fm/theme";

import { useTheme } from "../theme.tsx";
import { textStyle, type TextVariant } from "./Text.tsx";

export interface LinkProps {
  label: string;
  onPress: () => void;
  variant?: TextVariant;
  testID?: string;
}

interface KeyPress {
  key: string;
  repeat: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  preventDefault: () => void;
}

function followOnEnter(event: KeyPress, onPress: () => void) {
  if (event.key !== "Enter" || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  if (!event.repeat) onPress();
}

export function Link({ label, onPress, variant = "body", testID }: LinkProps) {
  const t = useTheme();
  const enter =
    Platform.OS === "web"
      ? { onKeyDownCapture: (event: unknown) => followOnEnter(event as KeyPress, onPress) }
      : null;
  return (
    <Pressable
      {...enter}
      testID={testID}
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ minHeight: size.touchTarget, minWidth: size.touchTarget, justifyContent: "center", alignSelf: "flex-start" }}
    >
      <NativeText style={[textStyle(t, variant, t.accent[700]), { textDecorationLine: "underline" }]}>{label}</NativeText>
    </Pressable>
  );
}
