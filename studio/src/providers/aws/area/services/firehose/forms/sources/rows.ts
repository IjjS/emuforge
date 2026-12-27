import { useEffect, useRef } from 'react';

import type { Change } from '../common/contract';
import { dependentError, type Dependent } from '../common/dependent';
import { useFields } from '../common/fields-context';

// What the lists and the required dependent choices of the source and the Iceberg forms share.

let added = 0;

/** The identity of a row the developer adds. */
export function newRowId(): string {
  return `added-${String((added += 1))}`;
}

/** The change of one row, found by its identity: the rows before it may have changed since. */
export function rowOf<Row extends { id: string }>(onChange: Change<readonly Row[]>, id: string): Change<Row> {
  return (update) => onChange((rows) => rows.map((row) => (row.id === id ? update(row) : row)));
}

/** Moves the focus to a path once the change that was just made is on the page. */
export function useFocusAfterChange(rows: unknown) {
  const { focus } = useFields();
  const target = useRef<string>(undefined);
  useEffect(() => {
    if (target.current !== undefined) focus(target.current);
    target.current = undefined;
  }, [rows, focus]);
  return (path: string) => {
    target.current = path;
  };
}

/** As `dependentError`, for a choice that cannot be left out. While its parent is missing, the parent says so. */
export function requiredError(child: Dependent, noun: string, parent: string | undefined): string | undefined {
  const failing = dependentError(child, noun, parent);
  if (failing !== undefined) return failing;
  return child.scope !== undefined && child.value === undefined ? `Choose ${noun}.` : undefined;
}
