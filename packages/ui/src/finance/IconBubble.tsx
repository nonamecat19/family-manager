import { View } from "react-native";

import { Icon, iconOr } from "../icons.tsx";
import { useTheme } from "../theme.tsx";
import { quietTint, stepTint } from "./tint.ts";

export interface IconBubbleProps {
  icon?: string | null;
  colorStep?: number;
  size?: number;
  quiet?: boolean;
}

export function IconBubble({ icon, colorStep = 0, size = 38, quiet = false }: IconBubbleProps) {
  const t = useTheme();
  const tint = quiet ? quietTint(t) : stepTint(t, colorStep);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center", backgroundColor: tint.bg }}>
      <Icon name={iconOr(icon)} size={Math.round(size * 0.5)} color={tint.fg} weight="fill" />
    </View>
  );
}
