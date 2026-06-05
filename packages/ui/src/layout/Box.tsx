import type { ReactNode } from "react";
import { View, type ViewStyle } from "react-native";

import { radius as tokenRadius, type Theme } from "@fm/theme";

import { useTheme } from "../theme.tsx";
import { pick, space, useBreakpoint, type Breakpoint, type Responsive, type Space } from "./responsive.ts";

export type Background = "none" | "bg" | "surface" | "sunken" | "accentSoft";
export type Corner = "none" | keyof Theme["radius"] | "full";

export interface BoxProps {
  children?: ReactNode;
  padding?: Responsive<Space>;
  paddingX?: Responsive<Space>;
  paddingY?: Responsive<Space>;
  background?: Background;
  radius?: Corner;
  border?: boolean;
  grow?: boolean;
  testID?: string;
}

export type Align = "start" | "center" | "end" | "stretch" | "baseline";
export type Justify = "start" | "center" | "end" | "between";

export interface InlineProps extends BoxProps {
  gap?: Responsive<Space>;
  align?: Align;
  justify?: Justify;
  wrap?: boolean;
}

export interface StackProps extends InlineProps {
  direction?: Responsive<"column" | "row">;
}

const ALIGN = { start: "flex-start", center: "center", end: "flex-end", stretch: "stretch", baseline: "baseline" } as const;
const JUSTIFY = { start: "flex-start", center: "center", end: "flex-end", between: "space-between" } as const;

function boxStyle(t: Theme, at: Breakpoint, props: BoxProps): ViewStyle {
  const { padding = "none", paddingX = padding, paddingY = padding, background = "none", radius = "none" } = props;
  return {
    paddingHorizontal: space(paddingX, at),
    paddingVertical: space(paddingY, at),
    ...(background === "none" ? null : { backgroundColor: background === "sunken" ? t.neutral[200] : t[background] }),
    ...(radius === "none" ? null : { borderRadius: radius === "full" ? tokenRadius.full : t.radius[radius] }),
    ...(props.border ? { borderWidth: 1, borderColor: t.divider } : null),
    ...(props.grow ? { flexGrow: 1, flexShrink: 1, minWidth: 0 } : null),
  };
}

export function Box(props: BoxProps) {
  const t = useTheme();
  const at = useBreakpoint();
  return (
    <View testID={props.testID} style={boxStyle(t, at, props)}>
      {props.children}
    </View>
  );
}

export function Stack(props: StackProps) {
  const t = useTheme();
  const at = useBreakpoint();
  const { direction = "column", gap = "none", align = "stretch", justify = "start", wrap = false } = props;
  return (
    <View
      testID={props.testID}
      style={{
        ...boxStyle(t, at, props),
        flexDirection: pick(direction, at),
        gap: space(gap, at),
        alignItems: ALIGN[align],
        justifyContent: JUSTIFY[justify],
        flexWrap: wrap ? "wrap" : "nowrap",
      }}
    >
      {props.children}
    </View>
  );
}

export function Inline({ align = "center", ...props }: InlineProps) {
  return <Stack {...props} align={align} direction="row" />;
}
