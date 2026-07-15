import { useEffect, useRef, type ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, useWindowDimensions, View, type ViewStyle } from "react-native";

import { dialogName } from "../dialogName.ts";
import { ScrollOwner } from "../layout/scrollOwner.ts";
import { useUiTranslate } from "../labels.tsx";
import { useTheme } from "../theme.tsx";
import { useReducedMotion } from "./motion.ts";

export type Placement = "bottom" | "center" | "side";

export interface OverlayProps {
  visible: boolean;
  onClose: () => void;
  onDismissed?: () => void;
  label: string;
  placement: Placement;
  children: ReactNode;
  testID?: string;
}

const FRAME: Record<Placement, ViewStyle> = {
  bottom: { flex: 1, justifyContent: "flex-end" },
  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },
  side: { flex: 1, flexDirection: "row", justifyContent: "flex-end" },
};

export function Overlay({ visible, onClose, onDismissed, label, placement, children, testID }: OverlayProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const reduced = useReducedMotion();
  const window = useWindowDimensions();
  const animation = reduced || Platform.OS === "web" ? "none" : placement === "bottom" ? "slide" : "fade";
  const dismissed = useRef(onDismissed);
  dismissed.current = onDismissed;
  const shown = useRef(visible);
  const reportsDismiss = Platform.OS === "web" || Platform.OS === "ios";
  useEffect(() => {
    if (shown.current && !visible && !reportsDismiss) dismissed.current?.();
    shown.current = visible;
  }, [visible, reportsDismiss]);
  return (
    <Modal
      visible={visible}
      transparent
      animationType={animation}
      onRequestClose={onClose}
      onDismiss={reportsDismiss ? () => dismissed.current?.() : undefined}
      {...dialogName(label)}
    >
      <ScrollOwner.Provider value={null}>
        <KeyboardAvoidingView behavior={Platform.OS === "web" ? undefined : "padding"} style={[FRAME[placement], { maxHeight: window.height }]}>
          <Pressable
            testID={testID ? `${testID}-scrim` : undefined}
            accessibilityRole="button"
            accessibilityLabel={tLabel("common.close")}
            focusable={false}
            tabIndex={-1}
            onPress={onClose}
            style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, backgroundColor: t.scrim }}
          />
          <View testID={testID} pointerEvents="box-none" style={placement === "center" ? { width: "100%", alignItems: "center" } : null}>
            {children}
          </View>
        </KeyboardAvoidingView>
      </ScrollOwner.Provider>
    </Modal>
  );
}
