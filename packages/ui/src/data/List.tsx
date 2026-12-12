import type { ReactElement } from "react";
import { ActivityIndicator, FlatList, Platform, SectionList as NativeSectionList, View } from "react-native";

import { Divider } from "../layout/Divider.tsx";
import { space, useBreakpoint, type Responsive, type Space } from "../layout/responsive.ts";
import { ScrollOwner, useNoScrollOwner } from "../layout/scrollOwner.ts";
import { useUiTranslate } from "../labels.tsx";
import { Label } from "../text/Heading.tsx";
import { useTheme } from "../theme.tsx";

interface ListBase<T> {
  keyOf: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactElement | null;
  header?: ReactElement;
  footer?: ReactElement;
  empty?: ReactElement;
  padding?: Responsive<Space>;
  gap?: Responsive<Space>;
  separators?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  onEndReached?: () => void;
  loadingMore?: boolean;
  testID?: string;
}

export interface ListProps<T> extends ListBase<T> {
  items: readonly T[];
}

export interface ListSection<T> {
  key: string;
  title: string;
  items: readonly T[];
}

export interface SectionListProps<T> extends ListBase<T> {
  sections: readonly ListSection<T>[];
  stickyHeaders?: boolean;
}

const END_THRESHOLD = 0.5;
const WINDOW_SIZE = 11;
const BATCH = 20;

function Separator() {
  return <Divider />;
}

function MoreFooter({ footer, loadingMore }: { footer?: ReactElement; loadingMore?: boolean }) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  if (!footer && !loadingMore) return null;
  return (
    <View>
      {loadingMore ? (
        <View style={{ paddingVertical: 16, alignItems: "center" }}>
          <ActivityIndicator size="small" color={t.accent[700]} aria-label={tLabel("ui.loadingMore")} />
        </View>
      ) : null}
      {footer}
    </View>
  );
}

function useListFrame<T>(props: ListBase<T>) {
  useNoScrollOwner();
  const at = useBreakpoint();
  return {
    contentContainerStyle: { padding: space(props.padding ?? "none", at), gap: space(props.gap ?? "none", at), flexGrow: 1 },
    ItemSeparatorComponent: props.separators ? Separator : undefined,
    ListHeaderComponent: props.header,
    ListFooterComponent: <MoreFooter footer={props.footer} loadingMore={props.loadingMore} />,
    ListEmptyComponent: props.empty,
    ...(props.onRefresh ? { onRefresh: props.onRefresh, refreshing: props.refreshing ?? false } : null),
    onEndReached: props.onEndReached,
    onEndReachedThreshold: END_THRESHOLD,
    windowSize: WINDOW_SIZE,
    maxToRenderPerBatch: BATCH,
    keyboardShouldPersistTaps: "handled" as const,
    showsVerticalScrollIndicator: Platform.OS === "web",
    testID: props.testID,
    ...(Platform.OS === "web" ? { tabIndex: 0 as const } : null),
  };
}

export function List<T>(props: ListProps<T>) {
  const frame = useListFrame(props);
  const { items, keyOf, renderItem } = props;
  return (
    <ScrollOwner.Provider value="List">
      <FlatList
        {...frame}
        style={{ flex: 1 }}
        data={items}
        keyExtractor={keyOf}
        renderItem={({ item, index }) => renderItem(item, index)}
      />
    </ScrollOwner.Provider>
  );
}

export function SectionHeader({ title }: { title: string }) {
  const t = useTheme();
  return (
    <View accessibilityRole="header" style={{ backgroundColor: t.bg, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 6 }}>
      <Label>{title}</Label>
    </View>
  );
}

export function SectionList<T>(props: SectionListProps<T>) {
  const frame = useListFrame(props);
  const { sections, keyOf, renderItem, stickyHeaders = true } = props;
  return (
    <ScrollOwner.Provider value="SectionList">
      <NativeSectionList
        {...frame}
        style={{ flex: 1 }}
        sections={sections.map((section) => ({ key: section.key, title: section.title, data: section.items }))}
        keyExtractor={keyOf}
        stickySectionHeadersEnabled={stickyHeaders}
        renderSectionHeader={({ section }) => <SectionHeader title={section.title} />}
        renderItem={({ item, index }) => renderItem(item, index)}
      />
    </ScrollOwner.Provider>
  );
}
