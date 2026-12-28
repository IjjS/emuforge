/** Why a listed ID has no summary, as returned. Both members are absent when the answer did not mention the ID. */
export interface BatchRefusal {
  code?: string | undefined;
  message?: string | undefined;
}

/** One listed ID with its summary, or with why it has none. */
export type BatchRow<T> =
  { id: string; value: T; refusal?: undefined } | { id: string; value?: undefined; refusal: BatchRefusal };

/** One entry of a batch answer's unprocessed IDs. */
export interface UnprocessedId extends BatchRefusal {
  id: string | undefined;
}

/**
 * A batch answer joined to the IDs it was asked for, in their order, whatever order it came in. Every ID keeps its
 * row, so its link stays. Leave SQL and diagnostics out of `values`: a list never shows them.
 */
export function joinBatch<T>(
  ids: readonly string[],
  values: readonly T[],
  idOf: (value: T) => string | undefined,
  unprocessed: readonly UnprocessedId[],
): BatchRow<T>[] {
  const found = new Map(values.map((value) => [idOf(value), value]));
  const refused = new Map(unprocessed.map(({ id, code, message }) => [id, { code, message }]));
  return ids.map((id) => {
    const value = found.get(id);
    return value === undefined ? { id, refusal: refused.get(id) ?? {} } : { id, value };
  });
}

/** A refusal as one line of a row. */
export function refusalText({ code, message }: BatchRefusal): string {
  const said = [code, message].filter(Boolean).join(': ');
  return said === '' ? 'No details returned for this ID.' : said;
}
