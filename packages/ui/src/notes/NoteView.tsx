import type { ReactNode } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, Text, View } from "react-native";

import { IconButton } from "../actions/IconButton.tsx";
import { Avatar } from "../data/Avatar.tsx";
import { EmptyState } from "../data/States.tsx";
import { Icon } from "../icons.tsx";
import { useTheme } from "../theme.tsx";
import { BLOCK_COLUMN_WIDTH, GUTTER_LANE } from "./BlockEditor.tsx";
import { PaneToggle, type PaneToggleProps } from "./Desktop.tsx";
import { AvatarStack } from "./NoteList.tsx";

export interface NoteAction {
  label: string;
  onPress: () => void;
}

export interface NoteToolbarProps {
  focus: boolean;
  back: NoteAction;
  breadcrumb: string;
  title: string;
  status: ReactNode;
  panes: readonly PaneToggleProps[];
  focusToggle: PaneToggleProps;
  star: NoteAction & { active: boolean };
  share: NoteAction;
  more: NoteAction;
  people?: { names: readonly string[]; text: string };
  compact?: boolean;
}

export function NoteToolbar({ focus, back, breadcrumb, title, status, panes, focusToggle, star, share, more, people, compact = false }: NoteToolbarProps) {
  const t = useTheme();
  const full = !focus && !compact;
  return (
    <View className="flex-row items-center gap-3 border-b px-5.5 py-3" style={{ borderColor: t.neutral[300] }}>
      {focus ? null : (
        <>
          <IconButton icon="arrow-left" label={back.label} size={16} color={t.neutral[700]} onPress={back.onPress} />
          {compact ? null : (
            <Text numberOfLines={1} className="shrink-0 font-fig text-12.5" style={{ color: t.neutral[700] }}>
              {breadcrumb}
            </Text>
          )}
          <Text numberOfLines={1} className="min-w-0 flex-1 font-fig text-12.5" style={{ color: t.text }}>
            {title}
          </Text>
        </>
      )}

      <View className={`ml-auto flex-row items-center gap-3.5 ${compact ? "shrink-0" : "min-w-0 shrink"}`}>
        {full && people && people.names.length > 0 ? (
          <View className="min-w-0 shrink flex-row items-center gap-1.75 rounded-2xl py-xs pl-1.25 pr-2.5" style={{ backgroundColor: t.accent[100] }}>
            <AvatarStack names={people.names} size={24} max={3} />
            <Text numberOfLines={1} className="shrink font-fig text-11.5" style={{ color: t.accent[800] }}>
              {people.text}
            </Text>
          </View>
        ) : null}

        <View className="shrink-0">{status}</View>

        {full ? panes.map((pane) => <PaneToggle key={pane.testID ?? pane.label} {...pane} />) : null}
        <PaneToggle {...focusToggle} />

        {full ? (
          <IconButton
            icon="star"
            label={star.label}
            size={16}
            weight={star.active ? "fill" : "regular"}
            color={star.active ? t.accent.DEFAULT : t.neutral[700]}
            onPress={star.onPress}
          />
        ) : null}
        {full ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={share.label}
            onPress={share.onPress}
            className="h-[30px] shrink-0 flex-row items-center gap-1.5 rounded-xl border px-3"
            style={{ borderColor: t.accent.DEFAULT }}
          >
            <Icon name="user-plus" size={14} color={t.accent.DEFAULT} />
            <Text className="font-fig-med text-13" style={{ color: t.accent[700] }}>
              {share.label}
            </Text>
          </Pressable>
        ) : null}
        {focus ? null : <IconButton icon="dots-three" testID="note-more" label={more.label} size={18} color={t.neutral[700]} onPress={more.onPress} />}
      </View>
    </View>
  );
}

export interface NoteDesktopProps {
  toolbar: ReactNode;
  notice?: string;
  meta?: readonly string[];
  editor: ReactNode;
  files: ReactNode;
  footnote?: string;
  bar?: ReactNode;
  panel?: ReactNode;
  overlays?: ReactNode;
  wide: boolean;
}

export function NoteDesktop({ toolbar, notice, meta, editor, files, footnote, bar, panel, overlays, wide }: NoteDesktopProps) {
  const t = useTheme();
  return (
    <View className="flex-1" style={{ backgroundColor: t.bg }}>
      {toolbar}
      {notice ? <Notice text={notice} /> : null}
      <View className="min-h-0 flex-1 flex-row">
        <View className="min-w-0 flex-1">
          <ScrollView contentContainerClassName="px-10 pb-11 pt-11">
            <View className="w-full self-center" style={{ maxWidth: BLOCK_COLUMN_WIDTH + (wide ? GUTTER_LANE : 0) }}>
              {meta && meta.length > 0 ? <MetaLine parts={meta} /> : null}
              {editor}
              {files}
              {footnote ? (
                <Text className="pt-4.5 font-fig text-12" style={{ color: t.neutral[700] }}>
                  {footnote}
                </Text>
              ) : null}
            </View>
          </ScrollView>
          {bar ? <View className="w-full items-center pb-[26px] pt-sm">{bar}</View> : null}
        </View>
        {panel}
      </View>
      {overlays}
    </View>
  );
}

export interface NotePhoneBarProps {
  back: NoteAction;
  place: string;
  names: readonly string[];
  share: NoteAction;
  more: NoteAction;
}

export function NotePhoneBar({ back, place, names, share, more }: NotePhoneBarProps) {
  const t = useTheme();
  return (
    <View className="flex-row items-center gap-2.5 px-lg pb-2.5 pt-1.5">
      <IconButton icon="caret-left" testID="note-back" label={back.label} size={20} color={t.accent.DEFAULT} onPress={back.onPress} />
      <Text className="font-fig text-13" style={{ color: t.neutral[700] }}>
        {place}
      </Text>
      <View className="ml-auto flex-row items-center gap-3">
        <AvatarStack names={names} size={24} max={2} />
        <IconButton icon="user-plus" label={share.label} size={18} color={t.neutral[800]} onPress={share.onPress} />
        <IconButton icon="dots-three" label={more.label} size={18} color={t.neutral[800]} onPress={more.onPress} />
      </View>
    </View>
  );
}

export interface NotePhoneProps {
  header: ReactNode;
  notice?: string;
  status: ReactNode;
  edited?: string;
  editor: ReactNode;
  files: ReactNode;
  footnote?: string;
  comments: ReactNode;
  bar?: ReactNode;
}

export function NotePhone({ header, notice, status, edited, editor, files, footnote, comments, bar }: NotePhoneProps) {
  const t = useTheme();
  return (
    <KeyboardAvoidingView className="flex-1" behavior="padding">
      {header}
      {notice ? <Notice text={notice} /> : null}
      <ScrollView contentContainerClassName="px-5 pb-xl">
        <View className="flex-row items-center gap-sm pb-2.5">
          {status}
          {edited ? (
            <Text numberOfLines={1} className="shrink font-fig text-11.5" style={{ color: t.neutral[700] }}>
              · {edited}
            </Text>
          ) : null}
        </View>
        {editor}
        {files}
        {footnote ? (
          <Text className="pt-lg font-fig text-12" style={{ color: t.neutral[700] }}>
            {footnote}
          </Text>
        ) : null}
        {comments}
      </ScrollView>
      {bar}
    </KeyboardAvoidingView>
  );
}

function Notice({ text }: { text: string }) {
  const t = useTheme();
  return (
    <Text className="px-5.5 py-sm font-fig text-12" style={{ color: t.neutral[700] }}>
      {text}
    </Text>
  );
}

function MetaLine({ parts }: { parts: readonly string[] }) {
  const t = useTheme();
  return (
    <View className="flex-row items-center gap-2.25 pb-2.5">
      {parts.map((part, index) => (
        <View key={`${index}-${part}`} className="flex-row items-center gap-2.25">
          {index > 0 ? (
            <Text className="font-fig text-11.5" style={{ color: t.neutral[600] }}>
              ·
            </Text>
          ) : null}
          <Text className="font-fig text-11.5" style={{ color: t.neutral[700] }}>
            {part}
          </Text>
        </View>
      ))}
    </View>
  );
}

export interface SharedNotebookView {
  id: string;
  name: string;
  count: string;
}

export interface SharedNoteView {
  id: string;
  title: string;
  when: string;
}

export interface SharedWithMeProps {
  title: string;
  wide: boolean;
  notebooks: readonly SharedNotebookView[];
  onOpenNotebook: (notebookId: string) => void;
  count?: string;
  notes?: readonly SharedNoteView[];
  onOpenNote?: (noteId: string) => void;
  empty?: { title: string; body: string };
  children?: ReactNode;
}

export function SharedWithMe({ title, wide, notebooks, onOpenNotebook, count, notes = [], onOpenNote, empty, children }: SharedWithMeProps) {
  const t = useTheme();
  const rows = notebooks.map((notebook) => (
    <Pressable
      key={notebook.id}
      accessibilityRole="button"
      onPress={() => onOpenNotebook(notebook.id)}
      className={`flex-row items-center gap-2.5 ${wide ? "py-2.5" : "py-sm"}`}
    >
      <Icon name="folder-simple" size={wide ? 16 : 15} color={t.accent[600]} />
      <Text className="font-fig text-14" style={{ color: t.text }}>
        {notebook.name}
      </Text>
      <Text className="ml-auto font-fig text-11.5" style={{ color: t.neutral[700] }}>
        {notebook.count}
      </Text>
    </Pressable>
  ));

  if (wide) {
    return (
      <View className="flex-1 px-10 py-9" style={{ backgroundColor: t.bg }}>
        <Text accessibilityRole="header" className="pb-lg font-cap text-22" style={{ color: t.text }}>
          {title}
        </Text>
        {empty && notebooks.length === 0 && notes.length === 0 ? <EmptyState title={empty.title} body={empty.body} /> : null}
        <ScrollView>
          {rows}
          {notes.map((note) => (
            <Pressable key={note.id} accessibilityRole="button" onPress={() => onOpenNote?.(note.id)} className="gap-xs py-2.5">
              <Text className="font-fig-med text-14" style={{ color: t.text }}>
                {note.title}
              </Text>
              <Text className="font-fig text-12" style={{ color: t.neutral[700] }}>
                {note.when}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    );
  }

  return (
    <View className="flex-1">
      <View className="flex-row items-end gap-sm px-5 pb-2.5 pt-1.5">
        <Text accessibilityRole="header" className="font-cap text-26" style={{ letterSpacing: -0.5, color: t.text }}>
          {title}
        </Text>
        {count ? (
          <Text className="pb-xs font-fig text-12" style={{ color: t.neutral[700] }}>
            {count}
          </Text>
        ) : null}
      </View>
      {notebooks.length > 0 ? <View className="px-5 pb-sm">{rows}</View> : null}
      {children}
    </View>
  );
}

export interface MemberView {
  id: string;
  name: string;
  email: string;
}

export function MemberRows({ members }: { members: readonly MemberView[] }) {
  const t = useTheme();
  return (
    <View>
      {members.map((member, i) => (
        <View
          key={member.id}
          className={`flex-row items-center gap-2.5 py-3 ${i === members.length - 1 ? "" : "border-b"}`}
          style={{ borderColor: t.divider }}
        >
          <Avatar name={member.name} size={32} />
          <View className="flex-1">
            <Text className="font-fig-bold text-14.5" style={{ color: t.text }} numberOfLines={1}>
              {member.name}
            </Text>
            <Text className="font-fig text-11.5" style={{ color: t.neutral[700] }}>
              {member.email}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}
