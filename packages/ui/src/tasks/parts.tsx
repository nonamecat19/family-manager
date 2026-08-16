import { Text, View } from "react-native";

import type { Theme } from "@fm/theme";

import { Touchable } from "../actions/Touchable.tsx";
import { BADGE_TEXT_MAX_SCALE } from "../data/Avatar.tsx";
import { Badge } from "../data/Badge.tsx";
import { useTheme } from "../theme.tsx";
import { shownPriority, visibleAssignees, type TaskAssigneeView, type TaskPriority } from "./types.ts";

export function assigneeTint(t: Theme, index: number): { bg: string; fg: string } {
  const slots = [
    { bg: t.accent[800], fg: t.accent[200] },
    { bg: t.accent2[700], fg: t.accent2[100] },
    { bg: t.accent[700], fg: t.accent[100] },
    { bg: t.accent2[800], fg: t.accent2[200] },
    { bg: t.neutral[800], fg: t.neutral[200] },
  ];
  return slots[((index % slots.length) + slots.length) % slots.length]!;
}

export function Initials({ text, index, size, ring = false }: { text: string; index: number; size: number; ring?: boolean }) {
  const t = useTheme();
  const tint = assigneeTint(t, index);
  return (
    <View
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: tint.bg,
        ...(ring ? { borderWidth: 2, borderColor: t.bg } : null),
      }}
    >
      <Text maxFontSizeMultiplier={BADGE_TEXT_MAX_SCALE} style={{ color: tint.fg, fontSize: size * 0.4, fontFamily: t.fonts?.bold }}>
        {text}
      </Text>
    </View>
  );
}

export function AssigneeStack({ assignees, size }: { assignees: readonly TaskAssigneeView[]; size: number }) {
  const t = useTheme();
  const { shown, more } = visibleAssignees(assignees);
  if (shown.length === 0) return null;
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      {shown.map((assignee, index) => (
        <View key={assignee.id} style={{ marginLeft: index > 0 ? -8 : 0, zIndex: shown.length - index }}>
          <Initials text={assignee.initials} index={assignee.tint ?? index} size={size} ring />
        </View>
      ))}
      {more > 0 ? (
        <View
          style={{
            marginLeft: -8,
            width: size,
            height: size,
            borderRadius: size / 2,
            borderWidth: 2,
            borderColor: t.bg,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: t.neutral[200],
          }}
        >
          <Text maxFontSizeMultiplier={BADGE_TEXT_MAX_SCALE} style={{ color: t.neutral[700], fontSize: size * 0.4, fontFamily: t.fonts?.bold }}>
            +{more}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function PriorityBadge({ priority, label }: { priority: TaskPriority; label: string }) {
  if (!shownPriority(priority)) return null;
  return <Badge label={label} tone={priority === "low" ? "neutral" : "danger"} />;
}

export function DoneToggle({
  done,
  label,
  onPress,
  disabled = false,
  size,
  testID,
}: {
  done: boolean;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  size: number;
  testID?: string;
}) {
  const t = useTheme();
  return (
    <Touchable
      testID={testID}
      label={label}
      selected={done}
      disabled={disabled}
      onPress={onPress}
      radius={size / 2}
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: size / 2,
        alignItems: "center",
        justifyContent: "center",
        ...(done ? { backgroundColor: t.accent.DEFAULT } : { borderWidth: 2, borderColor: t.neutral[600] }),
      }}
    >
      {done ? <View style={{ width: size / 2, height: size / 2, borderRadius: size / 4, backgroundColor: t.accentFg }} /> : null}
    </Touchable>
  );
}
