import { View } from "react-native";

import { useTheme } from "../theme.tsx";
import { space, useBreakpoint, type Responsive, type Space } from "./responsive.ts";

export interface DividerProps {
  vertical?: boolean;
  inset?: Responsive<Space>;
}

export function Divider({ vertical = false, inset = "none" }: DividerProps) {
  const t = useTheme();
  const margin = space(inset, useBreakpoint());
  return (
    <View
      style={
        vertical
          ? { width: 1, alignSelf: "stretch", marginVertical: margin, backgroundColor: t.divider }
          : { height: 1, alignSelf: "stretch", marginHorizontal: margin, backgroundColor: t.divider }
      }
    />
  );
}

export interface SpacerProps {
  size?: Responsive<Space>;
  horizontal?: boolean;
}

export function Spacer({ size, horizontal = false }: SpacerProps) {
  const at = useBreakpoint();
  if (size === undefined) return <View style={{ flexGrow: 1 }} />;
  const length = space(size, at);
  return <View style={horizontal ? { width: length, flexShrink: 0 } : { height: length, flexShrink: 0 }} />;
}
