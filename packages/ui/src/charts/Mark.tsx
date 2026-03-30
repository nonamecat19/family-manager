import Svg, { Circle, Path, Rect } from "react-native-svg";

import type { MarkShape } from "./series.ts";

export interface MarkProps {
  shape: MarkShape;
  color: string;
  size?: number;
}

export function Mark({ shape, color, size = 10 }: MarkProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 10 10" aria-hidden>
      {shape === "circle" ? <Circle cx={5} cy={5} r={4.5} fill={color} /> : null}
      {shape === "square" ? <Rect x={0.75} y={0.75} width={8.5} height={8.5} rx={1} fill={color} /> : null}
      {shape === "triangle" ? <Path d="M5 0.5L9.6 9H0.4z" fill={color} /> : null}
      {shape === "diamond" ? <Path d="M5 0L10 5 5 10 0 5z" fill={color} /> : null}
      {shape === "ring" ? <Circle cx={5} cy={5} r={3.6} fill="none" stroke={color} strokeWidth={2.2} /> : null}
      {shape === "bar" ? <Rect x={0} y={3} width={10} height={4} rx={1} fill={color} /> : null}
      {shape === "cross" ? <Path d="M3.6 0h2.8v3.6H10v2.8H6.4V10H3.6V6.4H0V3.6h3.6z" fill={color} /> : null}
      {shape === "hexagon" ? <Path d="M2.5 0.7h5L10 5 7.5 9.3h-5L0 5z" fill={color} /> : null}
    </Svg>
  );
}
