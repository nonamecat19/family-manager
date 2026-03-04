import type { ReactNode } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";

import { pressA11y } from "../actions/pressA11y.ts";
import { Avatar } from "../data/Avatar.tsx";
import { EmptyState } from "../data/States.tsx";
import { Icon } from "../icons.tsx";
import { useTheme } from "../theme.tsx";

export interface NoteListItem {
  id: string;
  title: string;
  preview?: string;
  starred?: boolean;
  shared?: boolean;
  editor?: string;
  meta: string;
  stamp: string;
  tasks?: string;
}

export type NoteListRow =
  | { kind: "header"; key: string; label: string }
  | { kind: "queued"; key: string; title: string }
  | { kind: "note"; key: string; note: NoteListItem };

export interface NoteListProps {
  rows: readonly NoteListRow[];
  density: "cards" | "dense";
  loading: boolean;
  notSyncedLabel: string;
  emptyTitle: string;
  emptyBody: string;
  onOpen: (noteId: string) => void;
  emptyAction?: { label: string; onPress: () => void };
  selectedId?: string;
  loadingMore?: boolean;
  onEndReached?: () => void;
}

export function NoteList({
  rows,
  density,
  loading,
  notSyncedLabel,
  emptyTitle,
  emptyBody,
  onOpen,
  emptyAction,
  selectedId = "",
  loadingMore = false,
  onEndReached,
}: NoteListProps) {
  const t = useTheme();

  if (loading) {
    return (
      <View className="items-center py-10">
        <ActivityIndicator color={t.accent.DEFAULT} />
      </View>
    );
  }

  if (rows.length === 0) return <EmptyState title={emptyTitle} body={emptyBody} action={emptyAction} />;

  return (
    <FlatList
      data={rows}
      keyExtractor={(row) => row.key}
      showsVerticalScrollIndicator={false}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.6}
      initialNumToRender={14}
      windowSize={7}
      maxToRenderPerBatch={12}
      removeClippedSubviews
      ListFooterComponent={
        loadingMore ? (
          <View className="items-center py-4">
            <ActivityIndicator color={t.accent.DEFAULT} />
          </View>
        ) : undefined
      }
      renderItem={({ item: row }) => {
        if (row.kind === "queued") {
          return (
            <View className="border-b px-lg py-3.25" style={{ borderColor: t.neutral[300] }}>
              <View className="flex-row items-center gap-1.75">
                <Text className="font-fig-med text-14" style={{ color: t.text }} numberOfLines={1}>
                  {row.title}
                </Text>
                <View className="ml-auto h-[7px] w-[7px] rounded-full" style={{ backgroundColor: t.neutral[600] }} />
              </View>
              <Text className="pt-xs font-fig text-11" style={{ color: t.neutral[700] }}>
                {notSyncedLabel}
              </Text>
            </View>
          );
        }
        if (row.kind === "header") {
          return (
            <Text className="px-lg pb-xs pt-3.5 font-fig-semi text-10 uppercase" style={{ letterSpacing: 1, color: t.neutral[700] }}>
              {row.label}
            </Text>
          );
        }
        const note = row.note;
        return density === "dense" ? (
          <DenseRow note={note} selected={note.id === selectedId} onPress={() => onOpen(note.id)} />
        ) : (
          <CardRow note={note} selected={note.id === selectedId} onPress={() => onOpen(note.id)} />
        );
      }}
    />
  );
}

function CardRow({ note, selected, onPress }: { note: NoteListItem; selected: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      {...pressA11y("button", { current: selected })}
      onPress={onPress}
      className="gap-1.25 border-b px-lg py-3.25"
      style={[{ borderColor: t.neutral[300] }, selected ? { backgroundColor: t.accent[100], borderLeftWidth: 2, borderLeftColor: t.accent.DEFAULT } : null]}
    >
      <View className="flex-row items-center gap-1.75">
        <Text numberOfLines={1} className="shrink font-fig-med text-14" style={{ color: t.text }}>
          {note.title}
        </Text>
        {note.starred ? <Icon name="star" size={12} color={t.accent.DEFAULT} weight="fill" /> : null}
        {note.shared ? (
          <View className="ml-auto">
            <Icon name="users" size={12} color={t.accent[600]} />
          </View>
        ) : null}
      </View>

      {note.preview ? (
        <Text numberOfLines={2} className="font-fig text-12 leading-[18px]" style={{ color: t.neutral[700] }}>
          {note.preview}
        </Text>
      ) : null}

      <View className="flex-row items-center gap-1.75">
        {note.editor ? <Avatar name={note.editor} size={16} /> : null}
        <Text className="font-fig text-11" style={{ color: t.neutral[700] }}>
          {note.meta}
        </Text>
        {note.tasks ? (
          <View className="ml-auto flex-row items-center gap-xs">
            <Icon name="check-square" size={12} color={t.neutral[600]} />
            <Text className="font-fig text-11" style={{ color: t.neutral[700] }}>
              {note.tasks}
            </Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

function DenseRow({ note, selected, onPress }: { note: NoteListItem; selected: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      {...pressA11y("button", { current: selected })}
      onPress={onPress}
      className="h-[30px] flex-row items-center gap-sm px-lg"
      style={selected ? { backgroundColor: t.accent[100] } : undefined}
    >
      <Text numberOfLines={1} className="shrink font-fig text-13" style={{ color: t.text }}>
        {note.title}
      </Text>
      {note.starred ? <Icon name="star" size={11} color={t.accent.DEFAULT} weight="fill" /> : null}
      <Text className="ml-auto font-fig text-11" style={{ color: t.neutral[700] }}>
        {note.stamp}
      </Text>
    </Pressable>
  );
}

export interface AvatarStackProps {
  names: readonly string[];
  size?: number;
  max?: number;
}

export function AvatarStack({ names, size = 24, max = 3 }: AvatarStackProps) {
  const t = useTheme();
  if (names.length === 0) return null;
  const shown = names.slice(0, max);
  const extra = names.length - shown.length;
  const overlap = Math.round(size * 0.32);
  return (
    <View className="flex-none flex-row items-center">
      {shown.map((name, i) => (
        <View
          key={`${name}-${i}`}
          className="items-center justify-center rounded-full border-[1.5px]"
          style={{ borderColor: t.bg, width: size, height: size, marginLeft: i === 0 ? undefined : -overlap }}
        >
          <Avatar name={name} size={size - 3} index={i} />
        </View>
      ))}
      {extra > 0 ? (
        <View
          accessibilityRole="image"
          accessibilityLabel={`+${extra}`}
          className="items-center justify-center rounded-full border-[1.5px]"
          style={{ borderColor: t.bg, backgroundColor: t.neutral[200], width: size, height: size, marginLeft: -overlap }}
        >
          <Text className="font-fig-semi" style={{ fontSize: size * 0.38, color: t.neutral[700] }}>
            +{extra}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export interface KeyHintProps {
  children: ReactNode;
  hidden?: boolean;
}

export function KeyHint({ children, hidden = false }: KeyHintProps) {
  const t = useTheme();
  return (
    <View
      aria-hidden={hidden || undefined}
      className="flex-none items-center justify-center rounded-md border px-1.5 py-0.5"
      style={{ borderColor: t.neutral[300], backgroundColor: t.neutral[100] }}
    >
      <Text className="font-fig-med text-11" style={{ color: t.neutral[700] }}>
        {children}
      </Text>
    </View>
  );
}
