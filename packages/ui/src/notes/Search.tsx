import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { pressA11y } from "../actions/pressA11y.ts";
import { Icon, type IconName } from "../icons.tsx";
import { Overlay } from "../overlays/Overlay.tsx";
import { useTheme } from "../theme.tsx";
import { KeyHint } from "./NoteList.tsx";
import { FailureNote } from "./Unsent.tsx";

export type SearchHitKind = "note" | "task" | "notebook";

export interface SearchHitView {
  key: string;
  kind: SearchHitKind;
  title: string;
  detail?: string;
}

export interface SearchHitGroup {
  label: string;
  hits: readonly SearchHitView[];
}

export interface SearchFacetView {
  key: string;
  label: string;
}

const GLYPH: Record<SearchHitKind, IconName> = {
  note: "file-text",
  task: "check-square",
  notebook: "folder-simple",
};

export interface FacetPillsProps {
  facets: readonly SearchFacetView[];
  active: string;
  onSelect: (key: string) => void;
}

export function FacetPills({ facets, active, onSelect }: FacetPillsProps) {
  const t = useTheme();
  return (
    <View className="flex-row flex-wrap gap-1.5">
      {facets.map((facet) => {
        const on = facet.key === active;
        return (
          <Pressable
            key={facet.key}
            {...pressA11y("button", { selected: on })}
            accessibilityLabel={facet.label}
            onPress={() => onSelect(facet.key)}
            className="flex-none rounded-full border px-2.25 py-0.75"
            style={{ borderColor: on ? t.accent.DEFAULT : "transparent", backgroundColor: on ? t.accent[100] : t.neutral[200] }}
          >
            <Text className="font-fig text-11.5" style={{ color: on ? t.accent[800] : t.neutral[800] }}>
              {facet.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export interface SearchPanelProps {
  title: string;
  query: string;
  onQueryChange: (query: string) => void;
  placeholder: string;
  facets: readonly SearchFacetView[];
  facet: string;
  onFacet: (key: string) => void;
  hits: readonly SearchHitView[];
  onOpen: (key: string) => void;
  hint: string;
  empty: string;
  searching: boolean;
  footer?: string;
}

export function SearchPanel({
  title,
  query,
  onQueryChange,
  placeholder,
  facets,
  facet,
  onFacet,
  hits,
  onOpen,
  hint,
  empty,
  searching,
  footer,
}: SearchPanelProps) {
  const t = useTheme();
  const blank = query.trim() === "";
  return (
    <View className="flex-1">
      <View className="gap-3 px-5 pb-2.5 pt-1.5">
        <Text accessibilityRole="header" className="font-cap text-26" style={{ letterSpacing: -0.5, color: t.text }}>
          {title}
        </Text>
        <View className="h-[38px] flex-row items-center gap-2.25 rounded-xl border px-2.75" style={{ borderColor: t.neutral[300], backgroundColor: t.surface }}>
          <Icon name="magnifying-glass" size={16} color={t.accent.DEFAULT} />
          <TextInput
            value={query}
            onChangeText={onQueryChange}
            placeholder={placeholder}
            placeholderTextColor={t.neutral[600]}
            testID="search-input"
            accessibilityLabel={placeholder}
            className="flex-1 font-fig text-14"
            style={{ color: t.text }}
          />
        </View>
        <FacetPills facets={facets} active={facet} onSelect={onFacet} />
      </View>

      <ScrollView className="px-3">
        {blank ? <Message text={hint} /> : null}
        {!blank && hits.length === 0 && !searching ? <Message text={empty} /> : null}
        {hits.map((hit) => (
          <Pressable
            key={hit.key}
            accessibilityRole="button"
            onPress={() => onOpen(hit.key)}
            className="flex-row items-center gap-2.75 rounded-xl px-sm py-2.75"
          >
            <Icon name={GLYPH[hit.kind]} size={17} color={t.neutral[700]} />
            <View className="min-w-0 flex-1 gap-0.5">
              <Text numberOfLines={1} className="font-fig-med text-14" style={{ color: t.text }}>
                {hit.title}
              </Text>
              {hit.detail ? (
                <Text numberOfLines={1} className="font-fig text-12" style={{ color: t.neutral[700] }}>
                  {hit.detail}
                </Text>
              ) : null}
            </View>
          </Pressable>
        ))}
        {footer ? (
          <Text className="px-sm py-3.5 font-fig text-11" style={{ color: t.neutral[700] }}>
            {footer}
          </Text>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Message({ text }: { text: string }) {
  const t = useTheme();
  return (
    <Text className="px-sm py-3.5 font-fig text-13" style={{ color: t.neutral[700] }}>
      {text}
    </Text>
  );
}

export interface NotesPaletteLabels {
  title: string;
  placeholder: string;
  hint: string;
  empty: string;
  navigate: string;
  filter: string;
  newNote: string;
}

export interface NotesPaletteProps {
  visible: boolean;
  onClose: () => void;
  query: string;
  onQueryChange: (query: string) => void;
  facets: readonly SearchFacetView[];
  facet: string;
  onFacet: (key: string) => void;
  groups: readonly SearchHitGroup[];
  onOpen: (key: string) => void;
  onCreate: () => void;
  createLabel: string;
  createShortcut: string;
  labels: NotesPaletteLabels;
  searching: boolean;
  footer?: string;
  failure?: string;
}

export function NotesPalette({
  visible,
  onClose,
  query,
  onQueryChange,
  facets,
  facet,
  onFacet,
  groups,
  onOpen,
  onCreate,
  createLabel,
  createShortcut,
  labels,
  searching,
  footer,
  failure,
}: NotesPaletteProps) {
  const t = useTheme();
  const [cursor, setCursor] = useState(0);
  const flat = groups.flatMap((group) => group.hits);
  const latest = useRef({ flat, cursor, facets, facet, onClose, onOpen, onCreate, onFacet });
  latest.current = { flat, cursor, facets, facet, onClose, onOpen, onCreate, onFacet };

  useEffect(() => {
    setCursor(0);
  }, [query, facet]);

  useEffect(() => {
    if (Platform.OS !== "web" || !visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const current = latest.current;
      if (event.key === "Escape") {
        event.preventDefault();
        current.onClose();
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        if (event.metaKey || event.ctrlKey) current.onCreate();
        else {
          const hit = current.flat[current.cursor];
          if (hit) {
            current.onOpen(hit.key);
            current.onClose();
          }
        }
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setCursor((c) => (current.flat.length === 0 ? 0 : Math.min(c + 1, current.flat.length - 1)));
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (event.key === "Tab") {
        event.preventDefault();
        const index = current.facets.findIndex((f) => f.key === current.facet);
        const next = current.facets[(index + 1) % current.facets.length];
        if (next) current.onFacet(next.key);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible]);

  const blank = query.trim() === "";
  let flatIndex = -1;

  return (
    <Overlay visible={visible} onClose={onClose} label={labels.title} placement="center">
        <View className="w-[660px] max-w-full overflow-hidden rounded-2xl" style={{ backgroundColor: t.surface }}>
          <View className="flex-row items-center gap-2.75 border-b px-4.5 py-3.75" style={{ borderColor: t.neutral[300] }}>
            <Icon name="magnifying-glass" size={18} color={t.accent.DEFAULT} />
            <TextInput
              value={query}
              onChangeText={onQueryChange}
              autoFocus
              placeholder={labels.placeholder}
              placeholderTextColor={t.neutral[600]}
              accessibilityLabel={labels.placeholder}
              className="flex-1 font-fig text-17"
              style={{ color: t.text }}
            />
            <KeyHint>⎋</KeyHint>
          </View>

          <View className="px-4.5 pb-xs pt-2.5">
            <FacetPills facets={facets} active={facet} onSelect={onFacet} />
          </View>

          <ScrollView className="max-h-[420px] px-sm pb-1.5 pt-sm">
            {blank ? <PaletteMessage text={labels.hint} /> : null}

            {groups.map((group) => (
              <View key={group.label}>
                <Text className="px-2.5 pb-1.25 pt-2.5 font-fig-semi text-10 uppercase" style={{ letterSpacing: 0.9, color: t.neutral[700] }}>
                  {group.label}
                </Text>
                {group.hits.map((hit) => {
                  flatIndex += 1;
                  const index = flatIndex;
                  return (
                    <HitRow
                      key={`${hit.key}-${index}`}
                      hit={hit}
                      query={query}
                      selected={index === cursor}
                      onPress={() => {
                        onOpen(hit.key);
                        onClose();
                      }}
                    />
                  );
                })}
              </View>
            ))}

            {!blank && flat.length === 0 && !searching ? <PaletteMessage text={labels.empty} /> : null}

            {failure ? <FailureNote message={failure} /> : null}

            {!blank ? (
              <Pressable accessibilityRole="button" onPress={onCreate} className="mt-1.5 flex-row items-center gap-2.75 rounded-xl px-2.5 py-2.25">
                <Icon name="plus-circle" size={16} color={t.accent.DEFAULT} />
                <Text className="font-fig text-13.5" style={{ color: t.text }}>
                  {createLabel}
                </Text>
                <View className="ml-auto">
                  <KeyHint hidden>{createShortcut}</KeyHint>
                </View>
              </Pressable>
            ) : null}
          </ScrollView>

          <View className="flex-row items-center gap-lg border-t px-4.5 py-2.25" style={{ borderColor: t.neutral[300] }}>
            <FooterHint keys="↑↓" label={labels.navigate} />
            <FooterHint keys="⇥" label={labels.filter} />
            <FooterHint keys={createShortcut} label={labels.newNote} />
            <Text className="ml-auto font-fig text-11" style={{ color: t.neutral[700] }}>
              {footer ?? ""}
            </Text>
          </View>
        </View>
    </Overlay>
  );
}

function PaletteMessage({ text }: { text: string }) {
  const t = useTheme();
  return (
    <Text className="px-2.5 py-3.5 font-fig text-12.5" style={{ color: t.neutral[700] }}>
      {text}
    </Text>
  );
}

function FooterHint({ keys, label }: { keys: string; label: string }) {
  const t = useTheme();
  return (
    <View className="flex-row items-center gap-1.25">
      <KeyHint>{keys}</KeyHint>
      <Text className="font-fig text-11" style={{ color: t.neutral[700] }}>
        {label}
      </Text>
    </View>
  );
}

function HitRow({ hit, query, selected, onPress }: { hit: SearchHitView; query: string; selected: boolean; onPress: () => void }) {
  const t = useTheme();
  const term = query.trim();
  const at = term === "" ? -1 : hit.title.toLowerCase().indexOf(term.toLowerCase());
  return (
    <Pressable
      {...pressA11y("button", { current: selected })}
      onPress={onPress}
      className="flex-row items-center gap-2.75 rounded-xl px-2.5 py-2.25"
      style={selected ? { backgroundColor: t.accent[100] } : undefined}
    >
      <Icon name={GLYPH[hit.kind]} size={16} color={selected ? t.accent[700] : t.neutral[700]} />
      <View className="min-w-0 flex-1 gap-0.5">
        <Text numberOfLines={1} className="font-fig-med text-13.5" style={{ color: t.text }}>
          {at < 0 ? (
            hit.title
          ) : (
            <>
              {hit.title.slice(0, at)}
              <Text style={{ backgroundColor: t.accent[200] }}>{hit.title.slice(at, at + term.length)}</Text>
              {hit.title.slice(at + term.length)}
            </>
          )}
        </Text>
        {hit.detail ? (
          <Text numberOfLines={1} className="font-fig text-11.5" style={{ color: t.neutral[700] }}>
            {hit.detail}
          </Text>
        ) : null}
      </View>
      {selected ? <KeyHint hidden>↵</KeyHint> : null}
    </Pressable>
  );
}
