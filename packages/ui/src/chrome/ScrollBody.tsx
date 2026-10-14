import type { ReactNode } from "react";
import { ScrollView } from "react-native";

export interface ScrollBodyProps {
  children: ReactNode;
  testID?: string;
}

export function ScrollBody({ children, testID }: ScrollBodyProps) {
  return (
    <ScrollView
      testID={testID}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-5 px-5.5 pb-7 pt-sm"
    >
      {children}
    </ScrollView>
  );
}
