import { Text as NativeText, View } from "react-native";

import { Icon, type IconName } from "../icons.tsx";
import { Text } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";

export interface AccountHeadingProps {
  title: string;
  body?: string;
  mark?: IconName;
}

export function AccountHeading({ title, body, mark }: AccountHeadingProps) {
  const t = useTheme();
  return (
    <View>
      {mark ? (
        <View
          style={{
            width: 44,
            height: 44,
            marginBottom: 16,
            borderRadius: 22,
            borderWidth: 1,
            borderColor: t.accent[700],
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name={mark} size={22} color={t.accent[700]} />
        </View>
      ) : null}
      <NativeText
        accessibilityRole="header"
        aria-level={1}
        style={{ color: t.text, fontFamily: t.fonts?.display, fontSize: 36, lineHeight: 36 * 1.12 }}
      >
        {title}
      </NativeText>
      {body ? (
        <View style={{ marginTop: 10 }}>
          <Text variant="small" tone="muted">
            {body}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
