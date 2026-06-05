import { Children, isValidElement, type ReactNode } from "react";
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
  const width = `${Math.floor(1_000_000 / perRow) / 10_000}%` as const;
  return (
    <View testID={testID} style={{ flexDirection: "row", flexWrap: "wrap", rowGap: between }}>
      {Children.toArray(children).map((item, index) => {
        const column = index % perRow;
        return (
          <View
            key={isValidElement(item) ? item.key : index}
            style={{
              width,
              paddingLeft: (between * column) / perRow,
              paddingRight: (between * (perRow - 1 - column)) / perRow,
            }}
          >
            {item}
          </View>
        );
      })}
    </View>
  );
}
