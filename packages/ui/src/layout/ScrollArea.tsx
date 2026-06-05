import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, ScrollView } from "react-native";

import { space, useBreakpoint, type Responsive, type Space } from "./responsive.ts";

export interface ScrollAreaProps {
  children: ReactNode;
  horizontal?: boolean;
  padding?: Responsive<Space>;
  gap?: Responsive<Space>;
  testID?: string;
}

export function ScrollArea({ children, horizontal = false, padding = "none", gap = "none", testID }: ScrollAreaProps) {
  const at = useBreakpoint();
  return (
    <ScrollView
      testID={testID}
      horizontal={horizontal}
      style={horizontal ? { flexGrow: 0, flexShrink: 0 } : undefined}
      tabIndex={Platform.OS === "web" ? 0 : undefined}
      showsHorizontalScrollIndicator={Platform.OS === "web"}
      showsVerticalScrollIndicator={Platform.OS === "web"}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: space(padding, at), gap: space(gap, at) }}
    >
      {children}
    </ScrollView>
  );
}

export function KeyboardArea({ children }: { children: ReactNode }) {
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      {children}
    </KeyboardAvoidingView>
  );
}
