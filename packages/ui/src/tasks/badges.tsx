import { Text, View } from "react-native";

import { BADGE_TEXT_MAX_SCALE } from "../data/Avatar.tsx";
import { Badge } from "../data/Badge.tsx";
import { useTheme } from "../theme.tsx";
import { DIFFICULTY_STEPS, difficultyLevel, shownPriority, type TaskDifficulty, type TaskPriority } from "./types.ts";

export interface PriorityBadgeProps {
  priority: TaskPriority;
  label: string;
}

export function PriorityBadge({ priority, label }: PriorityBadgeProps) {
  if (!shownPriority(priority)) return null;
  return <Badge label={label} tone={priority === "low" ? "neutral" : "danger"} />;
}

export function DifficultyMeter({ level, color, size = 10 }: { level: number; color: string; size?: number }) {
  const bar = Math.max(2, Math.round(size / 3.5));
  return (
    <View
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ flexDirection: "row", alignItems: "flex-end", gap: 1.5, height: size }}
    >
      {Array.from({ length: DIFFICULTY_STEPS }, (_, index) => (
        <View
          key={index}
          style={{
            width: bar,
            height: Math.round((size * (index + 1)) / DIFFICULTY_STEPS),
            borderRadius: 1,
            borderWidth: 1,
            borderColor: color,
            backgroundColor: index < level ? color : "transparent",
          }}
        />
      ))}
    </View>
  );
}

export interface DifficultyBadgeProps {
  difficulty: TaskDifficulty | undefined;
  label: string;
  testID?: string;
}

export function DifficultyBadge({ difficulty, label, testID }: DifficultyBadgeProps) {
  const t = useTheme();
  const level = difficultyLevel(difficulty);
  if (level === 0) return null;
  const fg = t.accent2[200];
  return (
    <View
      testID={testID}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        backgroundColor: t.accent2[800],
        borderRadius: t.radius.sm,
        paddingHorizontal: 8,
        paddingVertical: 3,
      }}
    >
      <DifficultyMeter level={level} color={fg} />
      <Text maxFontSizeMultiplier={BADGE_TEXT_MAX_SCALE} style={{ color: fg, fontSize: 11, fontWeight: "600", fontFamily: t.fonts?.semibold }}>
        {label}
      </Text>
    </View>
  );
}
