import type { ReactNode } from "react";
import { View } from "react-native";

import { space, type Space } from "../layout/responsive.ts";
import { useTheme } from "../theme.tsx";

export interface PanelProps {
  children?: ReactNode;
  padding?: Space;
  direction?: "column" | "row";
  testID?: string;
}

export function Panel({ children, padding = "none", direction = "column", testID }: PanelProps) {
  const t = useTheme();
  return (
    <View testID={testID} className="rounded-2xl" style={{ backgroundColor: t.neutral[100], padding: space(padding, "base"), flexDirection: direction }}>
      {children}
    </View>
  );
}
