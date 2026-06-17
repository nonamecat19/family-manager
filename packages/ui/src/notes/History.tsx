import { Pressable, Text, View } from "react-native";

import { EmptyState, InlineAction } from "../primitives.tsx";
import { useTheme } from "../theme.tsx";

export interface TrashEntry {
  id: string;
  title: string;
  detail: string;
}

export function TrashList({
  entries,
  restoreLabel,
  purgeLabel,
  emptyTitle,
  emptyBody,
  onRestore,
  onPurge,
}: {
  entries: readonly TrashEntry[];
  restoreLabel: string;
  purgeLabel: string;
  emptyTitle: string;
  emptyBody: string;
  onRestore: (id: string) => void;
  onPurge: (id: string) => void;
}) {
  const t = useTheme();
  if (entries.length === 0) return <EmptyState title={emptyTitle} body={emptyBody} />;
  return (
    <View>
      {entries.map((entry) => (
        <View key={entry.id} className="gap-xs border-b border-neutral-300 py-3">
          <Text numberOfLines={1} className="text-14.5 text-fg" style={{ fontFamily: t.fonts?.semibold }}>
            {entry.title}
          </Text>
          <Text className="text-12 text-neutral-700" style={{ fontFamily: t.fonts?.body }}>
            {entry.detail}
          </Text>
          <View className="flex-row gap-3.5">
            <InlineAction label={restoreLabel} onPress={() => onRestore(entry.id)} />
            <InlineAction label={purgeLabel} tone="danger" onPress={() => onPurge(entry.id)} />
          </View>
        </View>
      ))}
    </View>
  );
}

export interface VersionEntry {
  id: string;
  title: string;
  detail: string;
}

export function VersionList({
  entries,
  selectedId,
  onSelect,
}: {
  entries: readonly VersionEntry[];
  selectedId?: string;
  onSelect: (id: string) => void;
}) {
  const t = useTheme();
  return (
    <View className="gap-xs">
      {entries.map((entry) => {
        const selected = entry.id === selectedId;
        return (
          <Pressable
            key={entry.id}
            accessibilityRole="button"
            accessibilityLabel={`${entry.title}, ${entry.detail}`}
            accessibilityState={{ selected }}
            onPress={() => onSelect(entry.id)}
            className={`gap-0.5 rounded-xl px-3 py-sm ${selected ? "bg-accent-100" : "bg-surface"}`}
          >
            <Text className="text-13 text-fg" style={{ fontFamily: t.fonts?.semibold }}>
              {entry.title}
            </Text>
            <Text className="text-11.5 text-neutral-700" style={{ fontFamily: t.fonts?.body }}>
              {entry.detail}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export interface ComparedLine {
  key: string;
  text: string;
  change: "same" | "added" | "removed" | "changed";
  label?: string;
}

const LINE_TONE: Record<ComparedLine["change"], string> = {
  same: "",
  added: "border-l-2 border-accent bg-accent-100",
  removed: "border-l-2 border-neutral-600 bg-neutral-200",
  changed: "border-l-2 border-accent bg-surface",
};

export function VersionCompare({ lines }: { lines: readonly ComparedLine[] }) {
  const t = useTheme();
  return (
    <View className="gap-xs">
      {lines.map((line) => (
        <View key={line.key} className={`gap-0.5 rounded-md px-sm py-xs ${LINE_TONE[line.change]}`}>
          {line.label ? (
            <Text className="text-10.5 text-neutral-700" style={{ fontFamily: t.fonts?.semibold }}>
              {line.label}
            </Text>
          ) : null}
          <Text
            className={`text-14 text-fg ${line.change === "removed" ? "line-through" : ""}`}
            style={{ fontFamily: t.fonts?.body }}
          >
            {line.text}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function UndoBar({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel: string;
  onAction: () => void;
}) {
  const t = useTheme();
  return (
    <View
      accessibilityRole="alert"
      className="flex-row items-center gap-3 rounded-2xl border border-neutral-300 bg-surface px-3.5 py-3"
    >
      <Text className="flex-1 text-13 text-fg" style={{ fontFamily: t.fonts?.body }}>
        {message}
      </Text>
      <InlineAction label={actionLabel} onPress={onAction} />
    </View>
  );
}
