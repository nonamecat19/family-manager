import { Children, type ReactNode } from "react";
import { View } from "react-native";

import { pick, space, useBreakpoint, type Responsive, type Space } from "./responsive.ts";

export interface GridProps {
  children?: ReactNode;
  columns: Responsive<number>;
  gap?: Responsive<Space>;
  testID?: string;
}

export function Grid({ children, columns, gap = "md", testID }: GridProps) {
  const at = useBreakpoint();
  const perRow = Math.max(1, Math.floor(pick(columns, at)));
  const between = space(gap, at);
  const items = Children.toArray(children);
  const rows = Array.from({ length: Math.ceil(items.length / perRow) }, (_, row) =>
    Array.from({ length: perRow }, (_, column) => items[row * perRow + column]),
  );
  return (
    <View testID={testID} style={{ gap: between }}>
      {rows.map((row, index) => (
        <View key={index} style={{ flexDirection: "row", gap: between }}>
          {row.map((item, column) => (
            <View key={column} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 }}>
              {item}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
