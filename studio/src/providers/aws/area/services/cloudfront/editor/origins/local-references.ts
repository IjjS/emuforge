type UnavailableReference = 'renamed' | 'removed';
export type UnavailableReferences = ReadonlyMap<string, UnavailableReference>;

interface ReferenceRows<Row> {
  rows: Row[];
  unavailableIds: UnavailableReferences;
}

export function withReferenceRows<Row extends { key: string }, Draft extends ReferenceRows<Row>>(
  draft: Draft & ReferenceRows<Row>,
  rows: Row[],
  idOf: (row: Row) => string | undefined,
): Draft {
  const currentIds = new Set(rows.map(idOf));
  const currentKeys = new Set(rows.map(({ key }) => key));
  const unavailableIds = new Map(draft.unavailableIds);
  for (const id of unavailableIds.keys()) {
    if (currentIds.has(id)) unavailableIds.delete(id);
  }
  for (const row of draft.rows) {
    const id = idOf(row);
    if (id !== undefined && !currentIds.has(id)) {
      unavailableIds.set(id, currentKeys.has(row.key) ? 'renamed' : 'removed');
    }
  }
  return { ...draft, rows, unavailableIds };
}

export function localReferenceStatus(
  id: string | undefined,
  startingId: string | undefined,
  currentIds: ReadonlySet<string>,
  unavailableIds: UnavailableReferences,
) {
  if (id === undefined) return 'unset';
  if (currentIds.has(id)) return 'current';
  return unavailableIds.get(id) ?? (id === startingId ? 'missing-stored' : 'removed');
}
