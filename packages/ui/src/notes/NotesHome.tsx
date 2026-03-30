import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, SectionList, Text, View } from "react-native";

import { Chip } from "../actions/Chip.tsx";
import { IconButton } from "../actions/IconButton.tsx";
import type { IconName } from "../icons.tsx";
import { EmptyState } from "../data/States.tsx";
import { useTheme } from "../theme.tsx";
import { UndoBar } from "./History.tsx";
import { CaptureBar, NoteRow, PinnedCard, type CaptureBarProps, type ChecklistProgressProps, type NoteRowProps } from "./NoteSummary.tsx";
import { StatusStrip, type StatusStripProps } from "./Unsent.tsx";

export interface HomeFilter {
  key: string;
  label: string;
  active: boolean;
  onPress: () => void;
  testID?: string;
}

export interface HomeAction {
  icon: IconName;
  label: string;
  onPress: () => void;
  testID?: string;
}

export interface HomeNote extends NoteRowProps {
  key: string;
}

export interface HomePinned {
  key: string;
  title: string;
  preview?: string;
  progress?: ChecklistProgressProps;
  access?: "private" | "shared";
  accessLabel?: string;
  onPress: () => void;
}

export interface HomeSection {
  key: string;
  title: string;
  notes: HomeNote[];
}

export interface HomeNotice {
  message: string;
  actionLabel: string;
  onAction: () => void;
}

export interface NotesHomeProps {
  title: string;
  countLabel: string;
  actions?: HomeAction[];
  filtersLabel: string;
  filters: HomeFilter[];
  status?: StatusStripProps;
  pinnedLabel: string;
  pinned: HomePinned[];
  sections: HomeSection[];
  loading: boolean;
  loadingLabel: string;
  loadingMore?: boolean;
  onEndReached?: () => void;
  empty: { title: string; body?: string };
  notice?: HomeNotice;
  capture: CaptureBarProps;
}

export function NotesHome({
  title,
  countLabel,
  actions = [],
  filtersLabel,
  filters,
  status,
  pinnedLabel,
  pinned,
  sections,
  loading,
  loadingLabel,
  loadingMore = false,
  onEndReached,
  empty,
  notice,
  capture,
}: NotesHomeProps) {
  const t = useTheme();
  const shown = sections.filter((section) => section.notes.length > 0);
  const nothing = !loading && pinned.length === 0 && shown.length === 0;

  const header = (
    <View className="gap-sm pb-xs">
      <View className="flex-row items-end gap-sm px-5 pt-1.5">
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          className="flex-1 text-26"
          style={{ color: t.text, fontFamily: t.fonts?.display, letterSpacing: -0.5 }}
        >
          {title}
        </Text>
        <Text className="pb-xs text-12" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
          {countLabel}
        </Text>
        {actions.map((action) => (
          <IconButton
            key={action.label}
            icon={action.icon}
            label={action.label}
            size={17}
            color={t.neutral[700]}
            testID={action.testID}
            onPress={action.onPress}
          />
        ))}
      </View>
      <ScrollView
        horizontal
        accessibilityLabel={filtersLabel}
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ gap: 6, paddingHorizontal: 20 }}
      >
        {filters.map((filter) => (
          <Chip
            key={filter.key}
            label={filter.label}
            active={filter.active}
            tone="accent2"
            testID={filter.testID}
            onPress={filter.onPress}
          />
        ))}
      </ScrollView>
      {status ? <StatusStrip {...status} /> : null}
      {pinned.length > 0 ? (
        <View className="gap-sm pt-xs">
          <Text
            accessibilityRole="header"
            className="px-5 text-10 uppercase"
            style={{ color: t.neutral[700], fontFamily: t.fonts?.semibold, letterSpacing: 1 }}
          >
            {pinnedLabel}
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ gap: 10, paddingHorizontal: 20 }}
          >
            {pinned.map(({ key, ...card }) => (
              <View key={key} className="w-[168px]">
                <PinnedCard {...card} />
              </View>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
      <SectionList
        sections={shown.map((section) => ({ key: section.key, title: section.title, data: section.notes }))}
        keyExtractor={(note) => note.key}
        ListHeaderComponent={header}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={Platform.OS === "web"}
        stickySectionHeadersEnabled={false}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.6}
        initialNumToRender={14}
        windowSize={7}
        maxToRenderPerBatch={12}
        renderSectionHeader={({ section }) => (
          <Text
            accessibilityRole="header"
            className="px-5 pb-xs pt-3.5 text-10 uppercase"
            style={{ color: t.neutral[700], fontFamily: t.fonts?.semibold, letterSpacing: 1 }}
          >
            {section.title}
          </Text>
        )}
        renderItem={({ item: { key: _key, ...row } }) => (
          <View className="px-5">
            <NoteRow {...row} />
          </View>
        )}
        ListEmptyComponent={
          loading ? (
            <View className="items-center py-10">
              <ActivityIndicator accessibilityLabel={loadingLabel} color={t.accent.DEFAULT} />
            </View>
          ) : nothing ? (
            <EmptyState title={empty.title} body={empty.body} />
          ) : undefined
        }
        ListFooterComponent={
          loadingMore ? (
            <View className="items-center py-4">
              <ActivityIndicator accessibilityLabel={loadingLabel} color={t.accent.DEFAULT} />
            </View>
          ) : undefined
        }
      />
      <View className="gap-sm px-3 pb-sm pt-xs" style={{ backgroundColor: t.bg }}>
        {notice ? <UndoBar {...notice} /> : null}
        <CaptureBar {...capture} />
      </View>
    </KeyboardAvoidingView>
  );
}

export function NotesPlaceholder({
  title,
  body,
  action,
}: {
  title: string;
  body?: string;
  action?: { label: string; onPress: () => void };
}) {
  const t = useTheme();
  return (
    <View className="flex-1 items-center justify-center" style={{ backgroundColor: t.bg }}>
      <EmptyState title={title} body={body} action={action} />
    </View>
  );
}
