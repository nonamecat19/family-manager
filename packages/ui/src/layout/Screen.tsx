import type { ReactNode } from "react";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";

import { useTheme } from "../theme.tsx";

export interface ScreenProps {
  children: ReactNode;
  edges?: readonly Edge[];
  transparent?: boolean;
}

export function Screen({ children, edges, transparent = false }: ScreenProps) {
  const t = useTheme();
  return (
    <SafeAreaView className="flex-1" style={transparent ? undefined : { backgroundColor: t.bg }} edges={edges}>
      {children}
    </SafeAreaView>
  );
}
