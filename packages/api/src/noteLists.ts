export interface NoteLike {
  id: string;
}

export interface NotePagesLike<N extends NoteLike> {
  pages: readonly { notes: readonly N[] }[];
  pageParams: readonly unknown[];
}

export type NoteListData<N extends NoteLike> = readonly N[] | NotePagesLike<N>;

function patchRows<N extends NoteLike>(rows: readonly N[], noteId: string, patch: (note: N) => N) {
  let found = false;
  const next = rows.map((note) => {
    if (note.id !== noteId) return note;
    found = true;
    return patch(note);
  });
  return found ? next : rows;
}

export function patchNoteList<N extends NoteLike>(
  data: NoteListData<N> | undefined,
  noteId: string,
  patch: (note: N) => N,
): NoteListData<N> | undefined {
  if (!data) return data;
  if (Array.isArray(data)) return patchRows(data as readonly N[], noteId, patch);
  const paged = data as NotePagesLike<N>;
  let changed = false;
  const pages = paged.pages.map((page) => {
    const notes = patchRows(page.notes, noteId, patch);
    if (notes === page.notes) return page;
    changed = true;
    return { ...page, notes };
  });
  return changed ? { ...paged, pages } : paged;
}

export function flattenNotePages<N extends NoteLike>(data: NotePagesLike<N>): N[] {
  const seen = new Set<string>();
  const rows: N[] = [];
  for (const page of data.pages) {
    for (const note of page.notes) {
      if (seen.has(note.id)) continue;
      seen.add(note.id);
      rows.push(note);
    }
  }
  return rows;
}
