import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, ScrollView } from "react-native";

import { space, useBreakpoint, type Responsive, type Space } from "./responsive.ts";
import { ScrollOwner } from "./scrollOwner.ts";

export interface ScrollAreaProps {
  children: ReactNode;
  horizontal?: boolean;
  grow?: boolean;
  padding?: Responsive<Space>;
  gap?: Responsive<Space>;
  centered?: boolean;
  testID?: string;
}

export function ScrollArea({
  children,
  horizontal = false,
  grow = false,
  padding = "none",
  gap = "none",
  centered = false,
  testID,
}: ScrollAreaProps) {
  const at = useBreakpoint();
  const strip = grow ? { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 } : { flexGrow: 0, flexShrink: 0 };
  const area = (
    <ScrollView
      testID={testID}
      horizontal={horizontal}
      style={horizontal ? strip : undefined}
      tabIndex={Platform.OS === "web" ? 0 : undefined}
      showsHorizontalScrollIndicator={Platform.OS === "web"}
      showsVerticalScrollIndicator={Platform.OS === "web"}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        padding: space(padding, at),
        gap: space(gap, at),
        ...(centered ? { flexGrow: 1, justifyContent: "center" as const } : null),
      }}
    >
      {children}
    </ScrollView>
  );
  return horizontal ? area : <ScrollOwner.Provider value="ScrollArea">{area}</ScrollOwner.Provider>;
}

export function KeyboardArea({ children }: { children: ReactNode }) {
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      {children}
    </KeyboardAvoidingView>
  );
}
