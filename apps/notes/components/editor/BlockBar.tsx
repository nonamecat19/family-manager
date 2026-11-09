import { BlockType } from "@fm/sdk/notes/v1/notes_pb";
import { Pressable, Text, View } from "react-native";

import { useI18n, type TranslationKey } from "../i18n/index.ts";
import { Icon, organic, type IconName } from "@fm/ui/notes-app";


export interface BlockBarProps {
  active: BlockType;
  onSetType: (type: BlockType) => void;
  onComment?: () => void;
  onDone?: () => void;
  variant?: "floating" | "docked";
  canRetype?: boolean;
}

interface BarItem {
  type: BlockType;
  icon: IconName;
  labelKey: TranslationKey;
}

const ITEMS: readonly BarItem[] = [
  { type: BlockType.PARAGRAPH, icon: "text-aa", labelKey: "blockBar.text" },
  { type: BlockType.HEADING, icon: "text-h-two", labelKey: "blockBar.heading" },
  { type: BlockType.TODO, icon: "check-square", labelKey: "blockBar.todo" },
  { type: BlockType.BULLET, icon: "list-bullets", labelKey: "blockBar.bullet" },
  { type: BlockType.NUMBERED, icon: "list-numbers", labelKey: "blockBar.numbered" },
  { type: BlockType.QUOTE, icon: "quotes", labelKey: "blockBar.quote" },
  { type: BlockType.CODE, icon: "code", labelKey: "blockBar.code" },
  { type: BlockType.DIVIDER, icon: "minus", labelKey: "blockBar.divider" },
];

export function BlockBar({
  active,
  onSetType,
  onComment,
  onDone,
  variant = "floating",
  canRetype = true,
}: BlockBarProps) {
  const { t } = useI18n();
  const floating = variant === "floating";
  const glyph = floating ? 16 : 19;

  return (
    <View
      className={
        floating
          ? "flex-row items-center gap-0.5 self-center rounded-2xl bg-surface px-1.75 py-1.25"
          : "flex-row items-center gap-0.5 border-t border-neutral-300 bg-surface px-2.5 py-1.75"
      }
    >
      {ITEMS.map((item) => (
        <BarButton
          key={item.type}
          icon={item.icon}
          label={t(item.labelKey)}
          size={glyph}
          disabled={!canRetype}
          active={active === item.type}
          onPress={() => onSetType(item.type)}
        />
      ))}

      {onComment ? (
        <>
          <Separator visible={floating} />
          <BarButton
            icon="chat-teardrop-text"
            label={t("blockBar.comment")}
            size={glyph}
            disabled={false}
            active={false}
            onPress={onComment}
          />
        </>
      ) : null}

      {onDone ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("common.done")}
          onPress={onDone}
          className="ml-auto px-1.5 py-xs"
        >
          <Text className="font-fig-med text-14 text-accent-700">{t("common.done")}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Separator({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return <View className="mx-xs h-[16px] w-[1px] bg-neutral-400" />;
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
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      className={`items-center justify-center rounded-md p-1.25 ${disabled ? "opacity-40" : ""}`}
    >
      <Icon
        name={icon}
        size={size}
        color={active ? organic.accent[600] : organic.neutral[800]}
        weight={active && icon === "check-square" ? "fill" : "regular"}
      />
    </Pressable>
  );
}
