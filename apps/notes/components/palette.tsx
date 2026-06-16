import { useNoteSearch } from "@fm/api";
import { SearchFacet, type SearchHit } from "@fm/sdk/notes/v1/notes_pb";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { useI18n, type Translate, type TranslationKey } from "./i18n/index.ts";
import { Icon, organic, type IconName, pressA11y, dialogName } from "@fm/ui/notes-app";
import { FailureNote } from "@fm/ui/notes";
import { onceSaved } from "./editor/leaving.ts";
import { Kbd } from "./kit/index.ts";
import { desktopCommand, shortcut } from "./shortcuts.ts";


export interface PaletteProps {
  visible: boolean;
  onClose: () => void;
  onOpenNote: (noteId: string) => void;
  onOpenNotebook: (notebookId: string) => void;
  onCreateNote: (title: string) => Promise<void>;
}

export function FacetPill({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      {...pressA11y("button", { selected: active })}
      accessibilityLabel={label}
      onPress={onPress}
      className={`flex-none rounded-full border px-2.25 py-0.75 ${
        active ? "border-accent bg-accent-100" : "border-transparent bg-neutral-200"
      }`}
    >
      <Text className={`font-fig text-11.5 ${active ? "text-accent-800" : "text-neutral-800"}`}>
        {label}
      </Text>
    </Pressable>
  );
}

export const FACETS: readonly { facet: SearchFacet; labelKey: TranslationKey }[] = [
  { facet: SearchFacet.ALL, labelKey: "palette.facetAll" },
  { facet: SearchFacet.NOTES, labelKey: "palette.facetNotes" },
  { facet: SearchFacet.TASKS, labelKey: "palette.facetTasks" },
  { facet: SearchFacet.NOTEBOOKS, labelKey: "palette.facetNotebooks" },
];

export function Palette({ visible, onClose, onOpenNote, onOpenNotebook, onCreateNote }: PaletteProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [facet, setFacet] = useState<SearchFacet>(SearchFacet.ALL);
  const [cursor, setCursor] = useState(0);
  const [failed, setFailed] = useState(false);
  const creating = useRef(false);

  const search = useNoteSearch(query, facet, { limit: 20, enabled: visible });
  const hits = useMemo(() => search.data?.hits ?? [], [search.data]);

  useEffect(() => {
    setCursor(0);
  }, [query, facet]);

  useEffect(() => {
    if (!visible) {
      setQuery("");
      setFailed(false);
      setFacet(SearchFacet.ALL);
    }
  }, [visible]);

  const open = useCallback(
    (hit: SearchHit) => {
      if (hit.kind === SearchFacet.NOTEBOOKS && hit.notebookId !== "") onOpenNotebook(hit.notebookId);
      else if (hit.noteId !== "") onOpenNote(hit.noteId);
      onClose();
    },
    [onClose, onOpenNote, onOpenNotebook],
  );

  const create = useCallback(() => {
    const title = query.trim();
    if (title === "" || creating.current) return;
    creating.current = true;
    setFailed(false);
    void onceSaved(() => onCreateNote(title), onClose, () => setFailed(true)).finally(() => {
      creating.current = false;
    });
  }, [onClose, onCreateNote, query]);

  useEffect(() => {
    if (Platform.OS !== "web" || !visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        if (event.metaKey || event.ctrlKey) create();
        else {
          const hit = hits[cursor];
          if (hit) open(hit);
        }
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setCursor((c) => (hits.length === 0 ? 0 : Math.min(c + 1, hits.length - 1)));
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setCursor((c) => Math.max(0, c - 1));
        return;
      }
      if (event.key === "Tab") {
        event.preventDefault();
        setFacet((current) => {
          const index = FACETS.findIndex((f) => f.facet === current);
          return FACETS[(index + 1) % FACETS.length]?.facet ?? SearchFacet.ALL;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible, hits, cursor, onClose, open, create]);

  const grouped = useMemo(() => groupHits(hits, t), [hits, t]);
  let flatIndex = -1;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} {...dialogName(t("search.title"))}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("common.close")}
        onPress={onClose}
        className="flex-1 items-center"
      >
        {
}
        <View pointerEvents="none" className="absolute inset-0" style={SCRIM} />
        <Pressable
          accessibilityRole="none"
          onPress={() => undefined}
          className="mt-24 w-[660px] max-w-[92%] overflow-hidden rounded-2xl bg-surface"
        >
          <View className="flex-row items-center gap-2.75 border-b border-neutral-300 px-4.5 py-3.75">
            <Icon name="magnifying-glass" size={18} color={organic.accent.DEFAULT} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              autoFocus
              placeholder={t("palette.placeholder")}
              placeholderTextColor={organic.neutral[600]}
              accessibilityLabel={t("palette.placeholder")}
              className="flex-1 font-fig text-17 text-fg"
            />
            <Kbd>⎋</Kbd>
          </View>

          <View className="flex-row gap-1.5 px-4.5 pb-xs pt-2.5">
            {FACETS.map((f) => (
              <FacetPill
                key={f.facet}
                label={t(f.labelKey)}
                active={facet === f.facet}
                onPress={() => setFacet(f.facet)}
              />
            ))}
          </View>

          <ScrollView className="max-h-[420px] px-sm pb-1.5 pt-sm">
            {query.trim() === "" ? (
              <Text className="px-2.5 py-3.5 font-fig text-12.5 text-neutral-700">
                {t("palette.hint")}
              </Text>
            ) : null}

            {grouped.map((group) => (
              <View key={group.label}>
                <Text className="px-2.5 pb-1.25 pt-2.5 font-fig-semi text-10 uppercase text-neutral-600" style={{ letterSpacing: 0.9 }}>
                  {group.label}
                </Text>
                {group.hits.map((hit) => {
                  flatIndex += 1;
                  const index = flatIndex;
                  return (
                    <HitRow
                      key={`${hit.kind}-${hit.noteId}-${hit.notebookId}-${index}`}
                      hit={hit}
                      query={query}
                      selected={index === cursor}
                      onPress={() => open(hit)}
                    />
                  );
                })}
              </View>
            ))}

            {query.trim() !== "" && hits.length === 0 && !search.isPending ? (
              <Text className="px-2.5 py-3.5 font-fig text-12.5 text-neutral-700">
                {t("palette.empty")}
              </Text>
            ) : null}

            {failed ? (
              <FailureNote message={t("offline.captureNotSaved")} />
            ) : null}

            {query.trim() !== "" ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("palette.createNote", { query: query.trim() })}
                onPress={create}
                className="mt-1.5 flex-row items-center gap-2.75 rounded-xl px-2.5 py-2.25"
              >
                <Icon name="plus-circle" size={16} color={organic.accent.DEFAULT} />
                <Text className="font-fig text-13.5 text-fg">
                  {t("palette.createNote", { query: query.trim() })}
                </Text>
                <View className="ml-auto">
                  <Kbd>{shortcut("⏎")}</Kbd>
                </View>
              </Pressable>
            ) : null}
          </ScrollView>

          <View className="flex-row items-center gap-lg border-t border-neutral-300 px-4.5 py-2.25">
            <FooterHint keys="↑↓" label={t("palette.navigate")} />
            <FooterHint keys="⇥" label={t("palette.filter")} />
            <FooterHint keys={shortcut("⏎")} label={t("palette.newNote")} />
            <Text className="ml-auto font-fig text-11 text-neutral-700">
              {search.data
                ? t("palette.footer", { count: search.data.searchedNotes, ms: search.data.elapsedMs })
                : ""}
            </Text>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function FooterHint({ keys, label }: { keys: string; label: string }) {
  return (
    <View className="flex-row items-center gap-1.25">
      <Kbd>{keys}</Kbd>
      <Text className="font-fig text-11 text-neutral-700">{label}</Text>
    </View>
  );
}

function HitRow({
  hit,
  query,
  selected,
  onPress,
}: {
  hit: SearchHit;
  query: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      {...pressA11y("button", { current: selected })}
      accessibilityLabel={hit.title}
      onPress={onPress}
      className={`flex-row items-center gap-2.75 rounded-xl px-2.5 py-2.25 ${
        selected ? "bg-accent-100" : ""
      }`}
    >
      <Icon
        name={GLYPH[hit.kind] ?? "file-text"}
        size={16}
        color={selected ? organic.accent[700] : organic.neutral[700]}
      />
      <View className="min-w-0 flex-1 gap-0.5">
        <Highlighted
          text={hit.title}
          query={query}
          className="font-fig-med text-13.5 text-fg"
        />
        {hit.context !== "" || hit.snippet !== "" ? (
          <Text numberOfLines={1} className="font-fig text-11.5 text-neutral-700">
            {[hit.context, hit.snippet].filter((part) => part !== "").join(" · ")}
          </Text>
        ) : null}
      </View>
      {selected ? <Kbd>↵</Kbd> : null}
    </Pressable>
  );
}

function Highlighted({ text, query, className }: { text: string; query: string; className: string }) {
  const term = query.trim();
  const at = term === "" ? -1 : text.toLowerCase().indexOf(term.toLowerCase());
  if (at < 0) {
    return (
      <Text numberOfLines={1} className={className}>
        {text}
      </Text>
    );
  }
  return (
    <Text numberOfLines={1} className={className}>
      {text.slice(0, at)}
      <Text style={{ backgroundColor: organic.accent[200] }}>{text.slice(at, at + term.length)}</Text>
      {text.slice(at + term.length)}
    </Text>
  );
}

const GLYPH: Partial<Record<SearchFacet, IconName>> = {
  [SearchFacet.NOTES]: "file-text",
  [SearchFacet.TASKS]: "check-square",
  [SearchFacet.NOTEBOOKS]: "folder-simple",
};

interface HitGroup {
  label: string;
  hits: SearchHit[];
}

function groupHits(hits: readonly SearchHit[], t: Translate): HitGroup[] {
  const order: { kind: SearchFacet; label: string }[] = [
    { kind: SearchFacet.NOTES, label: t("palette.groupNotes") },
    { kind: SearchFacet.TASKS, label: t("palette.groupTasks") },
    { kind: SearchFacet.NOTEBOOKS, label: t("palette.groupNotebooks") },
  ];
  const groups: HitGroup[] = [];
  for (const { kind, label } of order) {
    const found = hits.filter((hit) => hit.kind === kind);
    if (found.length > 0) groups.push({ label, hits: found });
  }
  const rest = hits.filter(
    (hit) => hit.kind !== SearchFacet.NOTES && hit.kind !== SearchFacet.TASKS && hit.kind !== SearchFacet.NOTEBOOKS,
  );
  if (rest.length > 0) groups.push({ label: t("palette.groupNotes"), hits: rest });
  return groups;
}

export interface DesktopShortcutHandlers {
  onPalette: () => void;
  onNewNote: () => void;
  onFocus?: () => void;
  onShortcuts?: () => void;
  onLeaveFocus?: () => boolean;
}

export function useDesktopShortcuts(handlers: DesktopShortcutHandlers) {
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const current = latest.current;
      switch (desktopCommand(event)) {
        case "palette":
          event.preventDefault();
          current.onPalette();
          break;
        case "newNote":
          event.preventDefault();
          current.onNewNote();
          break;
        case "focus":
          if (!current.onFocus) return;
          event.preventDefault();
          current.onFocus();
          break;
        case "shortcuts":
          if (!current.onShortcuts) return;
          event.preventDefault();
          current.onShortcuts();
          break;
        case "leaveFocus":
          if (current.onLeaveFocus?.()) event.preventDefault();
          break;
        default:
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

const SCRIM = { backgroundColor: organic.bg, opacity: 0.62 } as const;
