import {
  ListDatabasesCommand,
  ListDataCatalogsCommand,
  type Database,
  type DataCatalogSummary,
} from '@aws-sdk/client-athena';

import type { TokenPage } from '../../../components/use-token-listing';
import { sendAthena } from './client';
import { findOnPages, pageInput, tokenPage, type PageRequest } from './pages';

export const LIST_DATA_CATALOGS = 'ListDataCatalogs';
export const LIST_DATABASES = 'ListDatabases';

/** The catalog that a named query's database belongs to. The query itself records no catalog. */
export const DEFAULT_DATA_CATALOG = 'AwsDataCatalog';

export type ListedDataCatalog = DataCatalogSummary & { CatalogName: string };
export type ListedDatabase = Database & { Name: string };

const isNamedCatalog = (catalog: DataCatalogSummary): catalog is ListedDataCatalog => Boolean(catalog.CatalogName);
const isNamedDatabase = (database: Database): database is ListedDatabase => Boolean(database.Name);

export const isDataCatalog = (catalog: ListedDataCatalog, name: string) => catalog.CatalogName === name;
export const isDatabase = (database: ListedDatabase, name: string) => database.Name === name;

export async function listDataCatalogs(
  endpoint: string,
  request: PageRequest,
  signal: AbortSignal,
): Promise<TokenPage<ListedDataCatalog>> {
  const command = new ListDataCatalogsCommand(pageInput(request));
  const answer = await sendAthena(
    endpoint,
    LIST_DATA_CATALOGS,
    (client, options) => client.send(command, options),
    signal,
  );
  return tokenPage((answer.DataCatalogsSummary ?? []).filter(isNamedCatalog), answer.NextToken);
}

/** The databases of one catalog. */
export async function listDatabases(
  endpoint: string,
  catalog: string,
  request: PageRequest,
  signal: AbortSignal,
): Promise<TokenPage<ListedDatabase>> {
  const command = new ListDatabasesCommand({ CatalogName: catalog, ...pageInput(request) });
  const answer = await sendAthena(endpoint, LIST_DATABASES, (client, options) => client.send(command, options), signal);
  return tokenPage((answer.DatabaseList ?? []).filter(isNamedDatabase), answer.NextToken);
}

export function findDataCatalog(
  endpoint: string,
  name: string,
  signal: AbortSignal,
): Promise<ListedDataCatalog | undefined> {
  return findOnPages(
    (token) => listDataCatalogs(endpoint, { token }, signal),
    (catalog) => isDataCatalog(catalog, name),
    LIST_DATA_CATALOGS,
  );
}

export function findDatabase(
  endpoint: string,
  catalog: string,
  name: string,
  signal: AbortSignal,
): Promise<ListedDatabase | undefined> {
  return findOnPages(
    (token) => listDatabases(endpoint, catalog, { token }, signal),
    (database) => isDatabase(database, name),
    LIST_DATABASES,
  );
}
