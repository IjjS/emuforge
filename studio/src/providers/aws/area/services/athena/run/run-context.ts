import { useState } from 'react';

import { useAthenaRead } from '../queries';
import { DEFAULT_DATA_CATALOG, findDatabase, LIST_DATA_CATALOGS, LIST_DATABASES } from '../shared/catalogs';
import { useQueryContext, type ContextStart, type QueryContextChoice } from '../shared/query-context';
import type { QueryDraft } from '../shared/visit';
import { findReturnedCatalog } from './returned-catalog';

/** What a loaded query says of its context. A blank name says nothing. */
function loadedContext(handed: QueryDraft | undefined): Partial<ContextStart> {
  if (handed?.kind === 'named') return { catalog: DEFAULT_DATA_CATALOG, database: handed.database };
  if (handed?.kind !== 'execution') return {};
  const { catalog, database } = handed;
  return { ...(catalog && { catalog }), ...(database && { database }) };
}

/** The database a loaded query names. Until it is cleared, nothing runs without a listed catalog and database. */
interface LoadedDatabase {
  label: string;
  name: string;
  /** Set while the emulator does not list the pair that is chosen. */
  guidance: string | undefined;
  clear: (() => void) | undefined;
}

export interface RunContext extends QueryContextChoice {
  loaded: LoadedDatabase | undefined;
  /** Something would be lost with the form. A name that only waits to be found was not changed. */
  changed: boolean;
}

/**
 * The context of a run, opened with what the loaded query says and nothing more. A database that came without a catalog
 * is looked for in each catalog the developer chooses.
 */
export function useRunContext(handed: QueryDraft | undefined): RunContext {
  const isCopy = handed?.kind === 'execution';
  const [opened, setOpened] = useState(() => loadedContext(handed));
  const [name, setName] = useState(opened.database);
  const [start, setStart] = useState<ContextStart | undefined>(() => {
    const { catalog, database = '' } = opened;
    return catalog === undefined ? undefined : { catalog, database };
  });
  const context = useQueryContext(start);
  if (start?.database === '') {
    // A form starts from a pair. A catalog that came alone keeps its own check, and its blank database goes at once.
    context.chooseDatabase(undefined);
    setStart(undefined);
  }

  const catalog = context.catalog.value?.CatalogName;
  // (provisional) A copy has its catalog as the read spells it, which is not always as the list does.
  const isRespelled = isCopy && context.catalog.state === 'missing';
  const spelling = useAthenaRead({
    key: [LIST_DATA_CATALOGS, 'returned', catalog ?? null],
    enabled: isRespelled,
    read: async (endpoint, signal) =>
      catalog === undefined ? undefined : findReturnedCatalog(endpoint, catalog, signal),
  });
  let shownCatalog = context.catalog;
  if (isRespelled) {
    const { value: listed, failure, loading, refresh: retry } = spelling;
    if (listed !== undefined) {
      context.chooseCatalog(listed);
      setOpened({ ...opened, catalog: listed.CatalogName });
    } else if (failure !== undefined) shownCatalog = { ...shownCatalog, state: 'failed', failure, retry };
    else if (loading) shownCatalog = { ...shownCatalog, state: 'checking' };
  }

  const isSought = name !== undefined && context.catalog.state === 'listed' && context.database.value === undefined;
  const search = useAthenaRead({
    key: [LIST_DATABASES, 'find', catalog ?? null, name ?? null],
    enabled: isSought,
    read: async (endpoint, signal) =>
      catalog === undefined || name === undefined ? undefined : findDatabase(endpoint, catalog, name, signal),
  });

  let { database } = context;
  if (isSought) {
    const { value, failure, loading, refresh: retry } = search;
    if (failure !== undefined) database = { state: 'failed', value: { Name: name }, failure, retry };
    else if (loading) database = { state: 'checking', value: { Name: name }, retry };
    else if (value !== undefined) database = { state: 'listed', value, retry };
    else database = { state: 'cleared', value: undefined, retry };
  }
  const verified = context.catalog.state === 'listed' && database.state === 'listed';
  const changed = catalog !== opened.catalog || (database.value?.Name ?? name) !== opened.database;
  if (name === undefined) return { ...context, catalog: shownCatalog, loaded: undefined, changed };

  let guidance: string | undefined;
  if (!verified && !isCopy) guidance = 'Choose a database for this query.';
  else if (!verified && catalog === undefined) guidance = 'Choose a catalog to resolve this database or clear it.';
  else if (!verified) guidance = 'Choose a listed catalog and database or clear this database.';
  return {
    ...context,
    catalog: shownCatalog,
    database,
    verified,
    settled: verified,
    changed,
    loaded: {
      label: isCopy ? 'Original database' : 'Saved database',
      name,
      guidance,
      clear: isCopy
        ? () => {
            context.chooseDatabase(undefined);
            setStart(undefined);
            setName(undefined);
          }
        : undefined,
    },
  };
}
