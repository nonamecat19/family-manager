import { Pressable, Text, View } from "react-native";

import { Icon, type IconName } from "../icons.tsx";
import { InlineAction } from "../actions/deprecated.tsx";
import { useTheme } from "../theme.tsx";

export interface StatusStripProps {
  label: string;
  tone?: "offline" | "busy" | "failed";
  onPress?: () => void;
}

const STRIP_ICON: Record<NonNullable<StatusStripProps["tone"]>, IconName> = {
  offline: "cloud-slash",
  busy: "cloud-check",
  failed: "cloud-slash",
};

export function StatusStrip({ label, tone = "busy", onPress }: StatusStripProps) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      disabled={!onPress}
      onPress={onPress}
      className="flex-row items-center gap-1.5 px-5 py-1.5"
    >
      <Icon name={STRIP_ICON[tone]} size={14} color={tone === "busy" ? t.accent[600] : t.neutral[700]} />
      <Text className="text-11.5" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function FailureNote({ message }: { message: string }) {
  const t = useTheme();
  return (
    <Text accessibilityLiveRegion="polite" className="text-11.5" style={{ color: t.danger, fontFamily: t.fonts?.body }}>
      {message}
    </Text>
  );
}

export interface UnsentAction {
  label: string;
  onPress: () => void;
  tone?: "accent" | "danger";
  disabled?: boolean;
}

export interface UnsentItem {
  id: string;
  title: string;
  text: string;
  reason: string;
  actions: UnsentAction[];
}

export interface UnsentListProps {
  title: string;
  body: string;
  items: UnsentItem[];
}

export function UnsentList({ title, body, items }: UnsentListProps) {
  const t = useTheme();
  if (items.length === 0) return null;
  return (
    <View>
      <Text
        className="mb-2.75 text-12 uppercase tracking-[1.2px]"
        style={{ color: t.neutral[700], fontFamily: t.fonts?.bold }}
      >
        {title}
      </Text>
      <View className="gap-3 rounded-2xl px-lg py-3.5" style={{ backgroundColor: t.neutral[100] }}>
        <Text className="text-13.5" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
          {body}
        </Text>
        {items.map((item) => (
          <View key={item.id} className="gap-1.5">
            <Text className="text-14" style={{ color: t.text, fontFamily: t.fonts?.bold }}>
              {item.title}
            </Text>
            {item.text !== "" ? (
              <Text selectable className="text-13" style={{ color: t.neutral[800], fontFamily: t.fonts?.body }}>
                {item.text}
              </Text>
            ) : null}
            <Text className="text-11.5" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
              {item.reason}
            </Text>
            <View className="flex-row flex-wrap items-center gap-3.5">
              {item.actions.map((action) => (
                <InlineAction
                  key={action.label}
                  label={action.label}
                  tone={action.tone}
                  disabled={action.disabled}
                  onPress={action.onPress}
                />
              ))}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}
