export interface RowGroup<N> {
  label: string;
  notes: readonly N[];
}

export type ListRow<N, Q> =
  | { kind: "queued"; key: string; item: Q }
  | { kind: "header"; key: string; label: string }
  | { kind: "note"; key: string; note: N };

export function buildListRows<N extends { id: string }, Q extends { clientId: string }>(
  queued: readonly Q[],
  groups: readonly RowGroup<N>[],
  showHeaders: boolean,
): ListRow<N, Q>[] {
  const rows: ListRow<N, Q>[] = [];
  for (const item of queued) rows.push({ kind: "queued", key: `queued:${item.clientId}`, item });
  for (const group of groups) {
    if (showHeaders) rows.push({ kind: "header", key: `header:${group.label}`, label: group.label });
    for (const note of group.notes) rows.push({ kind: "note", key: `note:${note.id}`, note });
  }
  return rows;
}
