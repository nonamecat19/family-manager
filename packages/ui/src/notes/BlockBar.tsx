import { Pressable, Text, View } from "react-native";

import { pressA11y } from "../actions/pressA11y.ts";
import { Icon, type IconName } from "../icons.tsx";
import { useTheme } from "../theme.tsx";
import type { NoteBlockKind } from "./BlockEditor.tsx";

export type BlockBarKind = Exclude<NoteBlockKind, "image">;

export interface BlockBarLabels {
  kinds: Record<BlockBarKind, string>;
  comment: string;
  done: string;
}

export interface BlockBarProps {
  labels: BlockBarLabels;
  active: BlockBarKind | null;
  onSetKind: (kind: BlockBarKind) => void;
  onComment?: () => void;
  onDone?: () => void;
  variant?: "floating" | "docked";
  canRetype?: boolean;
}

const ITEMS: readonly { kind: BlockBarKind; icon: IconName }[] = [
  { kind: "paragraph", icon: "text-aa" },
  { kind: "heading", icon: "text-h-two" },
  { kind: "todo", icon: "check-square" },
  { kind: "bullet", icon: "list-bullets" },
  { kind: "numbered", icon: "list-numbers" },
  { kind: "quote", icon: "quotes" },
  { kind: "code", icon: "code" },
  { kind: "divider", icon: "minus" },
];

export function BlockBar({ labels, active, onSetKind, onComment, onDone, variant = "floating", canRetype = true }: BlockBarProps) {
  const t = useTheme();
  const floating = variant === "floating";
  const glyph = floating ? 16 : 19;

  return (
    <View
      className={
        floating
          ? "flex-row items-center gap-0.5 self-center rounded-2xl px-1.75 py-1.25"
          : "flex-row items-center gap-0.5 border-t px-2.5 py-1.75"
      }
      style={{ backgroundColor: t.surface, borderColor: t.neutral[300] }}
    >
      {ITEMS.map((item) => (
        <BarButton
          key={item.kind}
          icon={item.icon}
          label={labels.kinds[item.kind]}
          size={glyph}
          disabled={!canRetype}
          active={active === item.kind}
          onPress={() => onSetKind(item.kind)}
        />
      ))}

      {onComment ? (
        <>
          {floating ? <View className="mx-xs h-[16px] w-[1px]" style={{ backgroundColor: t.neutral[400] }} /> : null}
          <BarButton icon="chat-teardrop-text" label={labels.comment} size={glyph} disabled={false} active={false} onPress={onComment} />
        </>
      ) : null}

      {onDone ? (
        <Pressable accessibilityRole="button" accessibilityLabel={labels.done} onPress={onDone} className="ml-auto px-1.5 py-xs">
          <Text className="font-fig-med text-14" style={{ color: t.accent[700] }}>
            {labels.done}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function BarButton({
  icon,
  label,
  size,
  active,
  disabled,
  onPress,
}: {
  icon: IconName;
  label: string;
  size: number;
  active: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      {...pressA11y("button", { selected: active, disabled })}
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      className={`items-center justify-center rounded-md p-1.25 ${disabled ? "opacity-40" : ""}`}
    >
      <Icon
        name={icon}
        size={size}
        color={active ? t.accent[600] : t.neutral[800]}
        weight={active && icon === "check-square" ? "fill" : "regular"}
      />
    </Pressable>
  );
}
