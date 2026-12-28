import { useState } from 'react';

import { useAthenaRead, type AthenaRead } from '../queries';
import {
  DEFAULT_DATA_CATALOG,
  findDatabase,
  LIST_DATA_CATALOGS,
  LIST_DATABASES,
  type ListedDataCatalog,
} from '../shared/catalogs';
import { useQueryContext, type ContextPart, type QueryContextChoice } from '../shared/query-context';
import type { QueryDraft } from '../shared/visit';
import { contextGuidance } from './context-guidance';
import { findReturnedCatalogs } from './returned-catalog';

/** What the form opened with. `null` is a catalog that no choice in the form brings back. */
interface Opened {
  catalog?: string | null;
  database?: string;
}

/** What a loaded query says of its context. A blank name says nothing. */
function loadedContext(handed: QueryDraft | undefined): { catalog?: string; database?: string } {
  if (handed?.kind === 'named') return { catalog: DEFAULT_DATA_CATALOG, database: handed.database };
  if (handed?.kind !== 'execution') return {};
  const { catalog, database } = handed;
  return { ...(catalog && { catalog }), ...(database && { database }) };
}

/** A name that a loaded query gives, with what is still to be done about it. */
interface Loaded {
  label: string;
  name: string;
  guidance: string | undefined;
}

interface LoadedDatabase extends Loaded {
  /** Go on without a database, also without one chosen in its place. A saved query needs one. */
  clear: (() => void) | undefined;
  /** The database chosen in its place, which `clear` takes out of the field too. */
  replacement: string | undefined;
}

export interface RunContext extends QueryContextChoice {
  /** The catalog of a copy, while more than one listed catalog can be it. */
  loadedCatalog: Loaded | undefined;
  /**
   * The database a loaded query names, with guidance while the pair is not settled. Until it is cleared, nothing runs
   * without a listed catalog and database.
   */
  loaded: LoadedDatabase | undefined;
  /** Why nothing can run in this context yet. */
  guidance: string | undefined;
  /** Something would be lost with the form. A name that only waits to be found was not changed. */
  changed: boolean;
}

/** What is known of the catalog that a copy came with, until a listed one takes its place. */
function returnedPart(
  returned: string,
  { value: found, failure, refresh: retry }: AthenaRead<ListedDataCatalog[]>,
): ContextPart<ListedDataCatalog> {
  const value = { CatalogName: returned };
  if (failure !== undefined) return { state: 'failed', value, failure, retry };
  if (found === undefined || found.length === 1) return { state: 'checking', value, retry };
  // Several can be it, so none is shown as chosen, also not the one that is spelled the same.
  return found.length === 0 ? { state: 'missing', value, retry } : { state: 'none', value: undefined, retry };
}

/**
 * The context of a run, opened with what the loaded query says and nothing more.
 *
 * - A saved query runs in its own pair, or in a database chosen for it by hand. Another catalog that happens to hold
 *   the saved name is no such choice.
 * - A copy of an execution has its catalog in lower case, so it is given the one listed catalog that can be it. Its
 *   database is looked for in every catalog that is chosen.
 */
export function useRunContext(handed: QueryDraft | undefined): RunContext {
  const isCopy = handed?.kind === 'execution';
  const [opened, setOpened] = useState<Opened>(() => loadedContext(handed));
  const [name, setName] = useState(opened.database);
  const [returned, setReturned] = useState(() => (isCopy ? loadedContext(handed).catalog : undefined));
  /** The catalog under which a database was chosen by hand. */
  const [chosenIn, setChosenIn] = useState<string>();
  const start = handed?.kind === 'named' ? { catalog: DEFAULT_DATA_CATALOG, database: handed.database } : undefined;
  const context = useQueryContext(start);

  const candidates = useAthenaRead({
    key: [LIST_DATA_CATALOGS, 'returned', returned ?? null],
    enabled: returned !== undefined,
    read: async (endpoint, signal) => (returned === undefined ? [] : findReturnedCatalogs(endpoint, returned, signal)),
  });
  const [listed, another] = candidates.value ?? [];
  if (returned !== undefined && listed !== undefined && another === undefined) {
    context.chooseCatalog(listed);
    setReturned(undefined);
    setOpened({ ...opened, catalog: listed.CatalogName });
  }
  const catalog = returned === undefined ? context.catalog : returnedPart(returned, candidates);
  const catalogName = catalog.value?.CatalogName;
  const isAmbiguous = returned !== undefined && catalog.state === 'none';

  const isSought =
    isCopy && name !== undefined && context.catalog.state === 'listed' && context.database.value === undefined;
  const search = useAthenaRead({
    key: [LIST_DATABASES, 'find', catalogName ?? null, name ?? null],
    enabled: isSought,
    read: async (endpoint, signal) =>
      catalogName === undefined || name === undefined ? undefined : findDatabase(endpoint, catalogName, name, signal),
  });

  let { database } = context;
  if (isSought) {
    const { value, failure, loading, refresh: retry } = search;
    if (failure !== undefined) database = { state: 'failed', value: { Name: name }, failure, retry };
    else if (loading) database = { state: 'checking', value: { Name: name }, retry };
    else if (value !== undefined) database = { state: 'listed', value, retry };
    else database = { state: 'missing', value: { Name: name }, retry };
  } else if (returned !== undefined && name !== undefined && !isAmbiguous) {
    // Nothing can be said of a database before its catalog is known.
    database = { state: catalog.state, value: { Name: name }, retry: catalog.retry };
  } else if (start !== undefined) {
    const isOriginal = catalogName === start.catalog && database.value?.Name === start.database;
    if (!isOriginal && chosenIn !== catalogName) database = { ...database, state: 'cleared', value: undefined };
  }

  const verified = catalog.state === 'listed' && database.state === 'listed';
  const parts = {
    ...context,
    catalog,
    database,
    verified,
    chooseCatalog: (next: ListedDataCatalog | undefined) => {
      if (returned !== undefined) {
        setReturned(undefined);
        setOpened({ ...opened, catalog: null });
      }
      context.chooseCatalog(next);
    },
    chooseDatabase: (next: Parameters<typeof context.chooseDatabase>[0]) => {
      setChosenIn(catalogName);
      context.chooseDatabase(next);
    },
    changed: (catalogName ?? returned) !== opened.catalog || (database.value?.Name ?? name) !== opened.database,
    loadedCatalog: isAmbiguous
      ? {
          label: 'Original data catalog',
          name: returned,
          guidance: 'More than one listed catalog can be this one. Choose the catalog for this query.',
        }
      : undefined,
  };
  if (name === undefined) {
    const settled = returned === undefined && context.settled;
    const guidance = settled ? undefined : (parts.loadedCatalog?.guidance ?? contextGuidance(parts, false));
    return { ...parts, settled, guidance, loaded: undefined };
  }

  let guidance: string | undefined;
  // One prompt for whatever keeps a saved query from its pair. The fields say what that is.
  if (!verified && !isCopy) guidance = 'Choose a database for this query.';
  else if (!verified) guidance = contextGuidance(parts, true);
  const chosen = context.database.value?.Name;
  return {
    ...parts,
    settled: verified,
    guidance: parts.loadedCatalog?.guidance ?? guidance,
    loaded: {
      label: isCopy ? 'Original database' : 'Saved database',
      name,
      guidance,
      clear: isCopy
        ? () => {
            context.chooseDatabase(undefined);
            setName(undefined);
          }
        : undefined,
      replacement: chosen === name ? undefined : chosen,
    },
  };
}
