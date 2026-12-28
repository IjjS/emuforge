import { useState } from 'react';

import { useAthenaRead } from '../queries';
import { DEFAULT_DATA_CATALOG, findDatabase, LIST_DATABASES } from '../shared/catalogs';
import { useQueryContext, type ContextStart, type QueryContextChoice } from '../shared/query-context';
import type { QueryDraft } from '../shared/visit';

/** What a loaded query says of its context. A blank name says nothing. */
export function loadedContext(handed: QueryDraft | undefined): Partial<ContextStart> {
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
}

/**
 * The context of a run, opened with what the loaded query says and nothing more. A database that came without a catalog
 * is looked for in each catalog the developer chooses.
 */
export function useRunContext(handed: QueryDraft | undefined): RunContext {
  const isCopy = handed?.kind === 'execution';
  const [name, setName] = useState(() => loadedContext(handed).database);
  const [start, setStart] = useState<ContextStart | undefined>(() => {
    const { catalog, database = '' } = loadedContext(handed);
    return catalog === undefined ? undefined : { catalog, database };
  });
  const context = useQueryContext(start);
  if (start?.database === '') {
    // A form starts from a pair. A catalog that came alone keeps its own check, and its blank database goes at once.
    context.chooseDatabase(undefined);
    setStart(undefined);
  }

  const catalog = context.catalog.value?.CatalogName;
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
  if (name === undefined) return { ...context, loaded: undefined };

  let guidance: string | undefined;
  if (!verified && !isCopy) guidance = 'Choose a database for this query.';
  else if (!verified && catalog === undefined) guidance = 'Choose a catalog to resolve this database or clear it.';
  else if (!verified) guidance = 'Choose a listed catalog and database or clear this database.';
  return {
    ...context,
    database,
    verified,
    settled: verified,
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
