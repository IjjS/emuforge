import { useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { useAthenaRead } from '../queries';
import {
  findDatabase,
  findDataCatalog,
  LIST_DATABASES,
  LIST_DATA_CATALOGS,
  type ListedDatabase,
  type ListedDataCatalog,
} from './catalogs';

/** The pair a form starts from, as a saved query records it. */
export interface ContextStart {
  catalog: string;
  database: string;
}

/**
 * What is known of one name of the context:
 * - `none`: nothing is chosen;
 * - `checking`: the lists are read until the name is found;
 * - `listed`: the emulator lists it, a database under the chosen catalog;
 * - `missing`: a starting name that the whole list does not hold. It stays selected until another is chosen;
 * - `cleared`: another catalog was chosen, and it does not hold the database. A replacement is still to be chosen;
 * - `failed`: the list could not be read. The name stays selected and nothing is known of it.
 */
export type ContextState = 'none' | 'checking' | 'listed' | 'missing' | 'cleared' | 'failed';

export interface ContextPart<T> {
  state: ContextState;
  /** What is selected: as listed, or its name alone while that is all there is. */
  value: T | undefined;
  failure?: RequestFailure | undefined;
  /** Check again after a failure. */
  retry: () => void;
}

export interface QueryContextChoice {
  catalog: ContextPart<ListedDataCatalog>;
  database: ContextPart<ListedDatabase>;
  chooseCatalog: (catalog: ListedDataCatalog | undefined) => void;
  chooseDatabase: (database: ListedDatabase | undefined) => void;
  /** The emulator lists both. The editor of a saved query runs only then. */
  verified: boolean;
  /** Nothing is unknown, missing or still to be replaced, so what is chosen can be sent. Either name may be absent. */
  settled: boolean;
}

interface Chosen {
  catalog: ListedDataCatalog | undefined;
  /** Chosen from the list, which says all there is to know. A starting name is looked up first. */
  catalogListed: boolean;
  database: ListedDatabase | undefined;
  databaseListed: boolean;
  /** A change of catalog cleared the database and none was chosen since. */
  owed: boolean;
}

function startFrom(start: ContextStart | undefined): Chosen {
  return {
    catalog: start && { CatalogName: start.catalog },
    catalogListed: false,
    database: start && { Name: start.database },
    databaseListed: false,
    owed: false,
  };
}

interface Lookup<T> {
  value: T | undefined;
  failure: RequestFailure | undefined;
  loading: boolean;
  refresh: () => void;
}

function partOf<T>(chosen: T | undefined, listed: boolean, lookup: Lookup<T>): ContextPart<T> {
  const { refresh: retry } = lookup;
  if (chosen === undefined) return { state: 'none', value: undefined, retry };
  if (listed) return { state: 'listed', value: chosen, retry };
  if (lookup.failure !== undefined) return { state: 'failed', value: chosen, failure: lookup.failure, retry };
  if (lookup.loading) return { state: 'checking', value: chosen, retry };
  if (lookup.value !== undefined) return { state: 'listed', value: lookup.value, retry };
  return { state: 'missing', value: chosen, retry };
}

/**
 * The catalog and database a query runs in. A database follows its catalog: a change of catalog keeps it when the new
 * catalog lists it on any page and clears it otherwise, and the starting catalog brings the starting database back.
 */
export function useQueryContext(start?: ContextStart): QueryContextChoice {
  const [chosen, setChosen] = useState(() => startFrom(start));
  const catalogName = chosen.catalog?.CatalogName;
  const databaseName = chosen.database?.Name;

  const catalogLookup = useAthenaRead({
    key: [LIST_DATA_CATALOGS, 'find', catalogName ?? null],
    enabled: catalogName !== undefined && !chosen.catalogListed,
    read: async (endpoint, signal) =>
      catalogName === undefined ? undefined : findDataCatalog(endpoint, catalogName, signal),
  });
  const catalog = partOf(chosen.catalog, chosen.catalogListed, catalogLookup);

  // The names are in the key, so an answer for an earlier catalog or database is dropped.
  const databaseLookup = useAthenaRead({
    key: [LIST_DATABASES, 'find', catalogName ?? null, databaseName ?? null],
    enabled: catalog.state === 'listed' && databaseName !== undefined && !chosen.databaseListed,
    read: async (endpoint, signal) =>
      catalogName === undefined || databaseName === undefined
        ? undefined
        : findDatabase(endpoint, catalogName, databaseName, signal),
  });

  const databaseRead = partOf(chosen.database, chosen.databaseListed, databaseLookup);
  const startsHere = catalogName === start?.catalog && databaseName === start?.database;
  let database = databaseRead;
  if (catalogName === undefined) {
    database = { ...databaseRead, state: 'none', value: undefined };
  } else if (chosen.database !== undefined && catalog.state !== 'listed') {
    // Nothing can be said of a database before its catalog is known. The catalog shows its own failure.
    database = { state: catalog.state, value: chosen.database, retry: catalog.retry };
  } else if ((databaseRead.state === 'missing' && !startsHere) || chosen.owed) {
    database = { ...databaseRead, state: 'cleared', value: undefined };
  }

  const settledStates: readonly ContextState[] = ['none', 'listed'];
  return {
    catalog,
    database,
    chooseCatalog: (next) => {
      if (next !== undefined && next.CatalogName === catalogName) {
        setChosen({ ...chosen, catalog: next, catalogListed: true });
        return;
      }
      const owed = chosen.owed || database.state === 'cleared';
      const restored = owed && start !== undefined && next?.CatalogName === start.catalog;
      setChosen({
        catalog: next,
        catalogListed: next !== undefined,
        database: restored ? { Name: start.database } : owed ? undefined : chosen.database,
        databaseListed: false,
        owed: owed && !restored,
      });
    },
    chooseDatabase: (next) => setChosen({ ...chosen, database: next, databaseListed: next !== undefined, owed: false }),
    verified: catalog.state === 'listed' && database.state === 'listed',
    settled: settledStates.includes(catalog.state) && settledStates.includes(database.state),
  };
}
