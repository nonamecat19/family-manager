import { createContext, useContext, type ReactNode } from "react";
import { useWindowDimensions } from "react-native";

const FontScaleContext = createContext<number | null>(null);

export function FontScaleProvider({ scale, children }: { scale: number; children: ReactNode }) {
  return <FontScaleContext.Provider value={scale}>{children}</FontScaleContext.Provider>;
}

export function useFontScale(): number {
  const override = useContext(FontScaleContext);
  const { fontScale } = useWindowDimensions();
  return override ?? fontScale;
}
