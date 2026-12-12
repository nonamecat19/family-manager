import type { ReactNode } from "react";
import { View } from "react-native";

import { Heading } from "../text/Heading.tsx";
import { Text } from "../text/Text.tsx";

export interface ListHeaderProps {
  title: string;
  count?: number | string;
  actions?: ReactNode;
  testID?: string;
}

export function ListHeader({ title, count, actions, testID }: ListHeaderProps) {
  return (
    <View
      testID={testID}
      style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", columnGap: 8, rowGap: 8, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 10 }}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
        <View style={{ flexShrink: 1, minWidth: 0 }}>
          <Heading level={1}>{title}</Heading>
        </View>
        {count !== undefined ? (
          <View style={{ paddingBottom: 4 }}>
            <Text variant="caption" tone="muted" tabular>
              {String(count)}
            </Text>
          </View>
        ) : null}
      </View>
      {actions ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginLeft: "auto", maxWidth: "100%" }}>
          {actions}
        </View>
      ) : null}
    </View>
  );
}
