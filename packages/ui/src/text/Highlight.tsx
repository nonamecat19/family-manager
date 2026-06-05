import { Text as NativeText } from "react-native";

import { useTheme } from "../theme.tsx";
import { Text, type TextProps } from "./Text.tsx";

export interface HighlightProps extends Omit<TextProps, "children" | "tone"> {
  text: string;
  query: string;
}

function split(text: string, query: string): string[] {
  const term = query.trim().replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
  return term === "" ? [text] : text.split(new RegExp(`(${term})`, "giu"));
}

export function Highlight({ text, query, ...props }: HighlightProps) {
  const t = useTheme();
  return (
    <Text {...props}>
      {split(text, query).map((part, index) =>
        index % 2 === 1 ? (
          <NativeText key={index} style={{ backgroundColor: t.accent[200] }}>
            {part}
          </NativeText>
        ) : (
          part
        ),
      )}
    </Text>
  );
}
