import { useContext, useEffect, useRef } from "react";
import { Text, View, type ViewStyle } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

import { Button } from "../actions/Button.tsx";
import { IconButton } from "../actions/IconButton.tsx";
import { useUiTranslate } from "../labels.tsx";
import { useTheme } from "../theme.tsx";

export interface ToastProps {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss?: () => void;
  duration?: number;
  tone?: "default" | "danger";
  floating?: boolean;
  testID?: string;
}

export function Toast({ message, actionLabel, onAction, onDismiss, duration, tone = "default", floating = false, testID }: ToastProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const bottom = useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  const dismissible = onDismiss !== undefined;
  useEffect(() => {
    if (!duration || !dismissible) return;
    const timer = setTimeout(() => dismiss.current?.(), duration);
    return () => clearTimeout(timer);
  }, [duration, dismissible]);
  const acting = actionLabel !== undefined && onAction !== undefined;
  const place: ViewStyle | null = floating ? { position: "absolute", left: 16, right: 16, bottom: bottom + 16 } : null;
  return (
    <View
      testID={testID}
      role={tone === "danger" ? "alert" : "status"}
      accessibilityLiveRegion={tone === "danger" ? "assertive" : "polite"}
      style={[
        {
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          columnGap: 12,
          rowGap: 4,
          paddingHorizontal: 14,
          paddingVertical: 10,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: tone === "danger" ? t.danger : t.neutral[300],
          backgroundColor: t.surface,
        },
        place,
      ]}
    >
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 160, minWidth: 0, paddingVertical: 4 }}>
        <Text style={{ color: tone === "danger" ? t.danger : t.text, fontSize: 13, lineHeight: 19, fontFamily: t.fonts?.body }}>{message}</Text>
      </View>
      <View style={{ alignItems: "flex-end", flexShrink: 1, marginLeft: "auto", maxWidth: "100%" }}>
        {acting ? <Button title={actionLabel} tone="link" onPress={onAction} testID={testID ? `${testID}-action` : undefined} /> : null}
        {onDismiss && !acting ? <IconButton icon="close" size={16} label={tLabel("common.close")} onPress={onDismiss} /> : null}
      </View>
    </View>
  );
}
