import { Text as NativeText, TextInput, View } from "react-native";

import { Icon } from "../icons.tsx";
import { TABULAR } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";

export interface AmountRowProps {
  label: string;
  value: string;
  onChangeValue: (next: string) => void;
  currency: string;
  invalid?: boolean;
  testID?: string;
}

export function AmountRow({ label, value, onChangeValue, currency, invalid = false, testID }: AmountRowProps) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "center", gap: 8 }}>
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        aria-invalid={invalid || undefined}
        value={value}
        onChangeText={onChangeValue}
        keyboardType="decimal-pad"
        inputMode="decimal"
        placeholder="0"
        placeholderTextColor={t.muted}
        selectionColor={t.accent.DEFAULT}
        style={{
          width: 160,
          paddingBottom: 6,
          textAlign: "right",
          fontSize: 30,
          color: t.text,
          fontFamily: t.fonts?.medium,
          borderBottomWidth: 1,
          borderBottomColor: invalid ? t.danger : t.neutral[700],
          ...TABULAR,
        }}
      />
      <NativeText style={{ paddingBottom: 8, color: t.accent[700], fontSize: 15, fontFamily: t.fonts?.medium }}>{currency}</NativeText>
      <View style={{ paddingBottom: 8 }}>
        <Icon name="calculator" size={19} color={t.muted} />
      </View>
    </View>
  );
}
