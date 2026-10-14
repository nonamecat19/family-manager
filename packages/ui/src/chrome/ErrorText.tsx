import type { ReactNode } from "react";
import { Text } from "react-native";

import { useTheme } from "../theme.tsx";

export interface ErrorTextProps {
  children: ReactNode;
  testID?: string;
}

export function ErrorText({ children, testID }: ErrorTextProps) {
  const t = useTheme();
  return (
    <Text testID={testID} role="alert" className="text-12" style={{ color: t.danger, fontFamily: t.fonts?.semibold }}>
      {children}
    </Text>
  );
}
