import { useNoteSearch } from "@fm/api";
import { SearchFacet, type SearchHit } from "@fm/sdk/notes/v1/notes_pb";
import type { NotesPaletteProps, SearchFacetView, SearchHitGroup, SearchHitKind, SearchHitView, SearchPanelProps } from "@fm/ui/notes";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { onceSaved } from "../editor/leaving.ts";
import { useI18n, type Translate, type TranslationKey } from "../i18n/index.ts";
import { shortcut } from "../shortcuts.ts";

export const FACETS: readonly { facet: SearchFacet; labelKey: TranslationKey }[] = [
  { facet: SearchFacet.ALL, labelKey: "palette.facetAll" },
  { facet: SearchFacet.NOTES, labelKey: "palette.facetNotes" },
  { facet: SearchFacet.TASKS, labelKey: "palette.facetTasks" },
  { facet: SearchFacet.NOTEBOOKS, labelKey: "palette.facetNotebooks" },
];

function facetViews(t: Translate): SearchFacetView[] {
  return FACETS.map((f) => ({ key: String(f.facet), label: t(f.labelKey) }));
}

function facetOf(key: string): SearchFacet {
  return FACETS.find((f) => String(f.facet) === key)?.facet ?? SearchFacet.ALL;
}

const KIND: Partial<Record<SearchFacet, SearchHitKind>> = {
  [SearchFacet.NOTES]: "note",
  [SearchFacet.TASKS]: "task",
  [SearchFacet.NOTEBOOKS]: "notebook",
};

function hitKey(hit: SearchHit, index: number): string {
  return `${hit.kind}-${hit.noteId}-${hit.notebookId}-${index}`;
}

function hitView(hit: SearchHit, index: number): SearchHitView {
  const detail = [hit.context, hit.snippet].filter((part) => part !== "").join(" · ");
  return { key: hitKey(hit, index), kind: KIND[hit.kind] ?? "note", title: hit.title, detail: detail || undefined };
}

function groupHits(hits: readonly SearchHit[], t: Translate): SearchHitGroup[] {
  const order: { kind: SearchFacet; label: string }[] = [
    { kind: SearchFacet.NOTES, label: t("palette.groupNotes") },
    { kind: SearchFacet.TASKS, label: t("palette.groupTasks") },
    { kind: SearchFacet.NOTEBOOKS, label: t("palette.groupNotebooks") },
  ];
  const indexed = hits.map((hit, index) => ({ hit, index }));
  const groups: SearchHitGroup[] = [];
  for (const { kind, label } of order) {
    const found = indexed.filter(({ hit }) => hit.kind === kind);
    if (found.length > 0) groups.push({ label, hits: found.map(({ hit, index }) => hitView(hit, index)) });
  }
  const rest = indexed.filter(({ hit }) => hit.kind !== SearchFacet.NOTES && hit.kind !== SearchFacet.TASKS && hit.kind !== SearchFacet.NOTEBOOKS);
  if (rest.length > 0) groups.push({ label: t("palette.groupNotes"), hits: rest.map(({ hit, index }) => hitView(hit, index)) });
  return groups;
}

export interface HitTarget {
  onOpenNote: (noteId: string) => void;
  onOpenNotebook: (notebookId: string) => void;
}

function openHit(hits: readonly SearchHit[], key: string, target: HitTarget) {
  const index = hits.findIndex((hit, i) => hitKey(hit, i) === key);
  const hit = hits[index];
  if (!hit) return;
  if (hit.kind === SearchFacet.NOTEBOOKS && hit.notebookId !== "") target.onOpenNotebook(hit.notebookId);
  else if (hit.noteId !== "") target.onOpenNote(hit.noteId);
}

export interface PaletteInput extends HitTarget {
  visible: boolean;
  onClose: () => void;
  onCreateNote: (title: string) => Promise<void>;
}

export function usePalette({ visible, onClose, onOpenNote, onOpenNotebook, onCreateNote }: PaletteInput): NotesPaletteProps {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [facet, setFacet] = useState<SearchFacet>(SearchFacet.ALL);
  const [failed, setFailed] = useState(false);
  const creating = useRef(false);

  const search = useNoteSearch(query, facet, { limit: 20, enabled: visible });
  const hits = useMemo(() => search.data?.hits ?? [], [search.data]);

  useEffect(() => {
    if (!visible) {
      setQuery("");
      setFailed(false);
      setFacet(SearchFacet.ALL);
    }
  }, [visible]);

  const create = useCallback(() => {
    const title = query.trim();
    if (title === "" || creating.current) return;
    creating.current = true;
    setFailed(false);
    void onceSaved(() => onCreateNote(title), onClose, () => setFailed(true)).finally(() => {
      creating.current = false;
    });
  }, [onClose, onCreateNote, query]);

  return {
    visible,
    onClose,
    query,
    onQueryChange: setQuery,
    facets: facetViews(t),
    facet: String(facet),
    onFacet: (key) => setFacet(facetOf(key)),
    groups: groupHits(hits, t),
    onOpen: (key) => openHit(hits, key, { onOpenNote, onOpenNotebook }),
    onCreate: create,
    createLabel: t("palette.createNote", { query: query.trim() }),
    createShortcut: shortcut("⏎"),
    labels: {
      title: t("search.title"),
      placeholder: t("palette.placeholder"),
      hint: t("palette.hint"),
      empty: t("palette.empty"),
      navigate: t("palette.navigate"),
      filter: t("palette.filter"),
      newNote: t("palette.newNote"),
    },
    searching: search.isPending,
    footer: search.data ? t("palette.footer", { count: search.data.searchedNotes, ms: search.data.elapsedMs }) : undefined,
    failure: failed ? t("offline.captureNotSaved") : undefined,
  };
}

export function useSearchPanel(target: HitTarget): SearchPanelProps {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [facet, setFacet] = useState<SearchFacet>(SearchFacet.ALL);
  const search = useNoteSearch(query, facet, { limit: 40 });
  const hits = search.data?.hits ?? [];

  return {
    title: t("search.title"),
    query,
    onQueryChange: setQuery,
    placeholder: t("search.placeholder"),
    facets: facetViews(t),
    facet: String(facet),
    onFacet: (key) => setFacet(facetOf(key)),
    hits: hits.map(hitView),
    onOpen: (key) => openHit(hits, key, target),
    hint: t("search.hint"),
    empty: t("search.empty"),
    searching: search.isPending,
    footer: search.data ? t("palette.footer", { count: search.data.searchedNotes, ms: search.data.elapsedMs }) : undefined,
  };
}
