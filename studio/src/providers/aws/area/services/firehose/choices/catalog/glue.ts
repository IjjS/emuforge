import {
  GetCatalogsCommand,
  GetDatabasesCommand,
  GetTablesCommand,
  GetTableVersionsCommand,
  GlueClient,
} from '@aws-sdk/client-glue';

import type { ChoiceSource } from '../../../../components/use-paged-choices';
import type { TokenPage } from '../../../../components/use-token-listing';
import { text, withValues } from '../../../../lib/ec2-client';
import { createAwsClient } from '../../../../../../../lib/aws/client-factory';
import { RequestError } from '../../../../../../../lib/aws/request';
import { CHOICE_PAGE_SIZE, choiceKey, described, HELD, pageOf, senderOf } from './shared';

// Glue's catalogs, databases, tables, columns and versions. A database is read in its catalog, a table in both, and so
// on; without a catalog Glue reads the account's default one.

export const GET_CATALOGS = 'GetCatalogs';
export const GET_DATABASES = 'GetDatabases';
export const GET_TABLES = 'GetTables';
export const GET_TABLE_VERSIONS = 'GetTableVersions';

const sendGlue = senderOf((endpoint) => createAwsClient(GlueClient, { endpoint }));

/** A catalog: a schema takes its ID, an Iceberg destination its ARN. */
export interface CatalogChoice {
  id?: string;
  arn?: string;
  description?: string;
}

export interface DatabaseChoice {
  name: string;
  description?: string;
}

export interface ColumnChoice {
  name: string;
  type?: string;
}

export interface TableChoice {
  name: string;
  type?: string;
  location?: string;
  columns: ColumnChoice[];
}

export interface TableVersionChoice {
  id: string;
  table?: string;
}

export interface DatabaseScope {
  /** The default catalog when absent or blank. */
  catalogId?: string | undefined;
}

export interface TableScope extends DatabaseScope {
  database: string;
}

export interface VersionScope extends TableScope {
  table: string;
}

function pageInput(token: string | undefined, pageSize: number) {
  return { MaxResults: pageSize, ...(token === undefined ? {} : { NextToken: token }) };
}

function catalogInput(catalogId: string | undefined) {
  const id = text(catalogId);
  return id === undefined ? {} : { CatalogId: id };
}

/**
 * The ID Glue reads a catalog by, from the catalog's ARN: the account, and for a catalog below the default one its
 * path. A stream returns the ARN alone, so the databases of a stream's catalog are read by this ID.
 */
export function catalogIdOfArn(arn: string | undefined): string | undefined {
  const [, account, path] = /^arn:[^:]+:glue:[^:]*:([^:]+):catalog(?:\/(.+))?$/.exec(arn ?? '') ?? [];
  return account === undefined || path === undefined ? account : `${account}:${path}`;
}

/** One page of the catalogs. The default catalog is listed only when the root is asked for. */
export async function getCatalogs(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
  pageSize = CHOICE_PAGE_SIZE,
): Promise<TokenPage<CatalogChoice>> {
  const output = await sendGlue(
    endpoint,
    GET_CATALOGS,
    (client, abortSignal) =>
      client.send(new GetCatalogsCommand({ IncludeRoot: true, ...pageInput(token, pageSize) }), { abortSignal }),
    signal,
  );
  return pageOf(
    (output.CatalogList ?? []).map(({ CatalogId, ResourceArn, Description }) =>
      withValues<CatalogChoice>({}, { id: text(CatalogId), arn: text(ResourceArn), description: text(Description) }),
    ),
    output.NextToken,
  );
}

export async function getDatabases(
  endpoint: string,
  { catalogId }: DatabaseScope,
  token: string | undefined,
  signal: AbortSignal,
  pageSize = CHOICE_PAGE_SIZE,
): Promise<TokenPage<DatabaseChoice>> {
  const output = await sendGlue(
    endpoint,
    GET_DATABASES,
    (client, abortSignal) =>
      client.send(new GetDatabasesCommand({ ...catalogInput(catalogId), ...pageInput(token, pageSize) }), {
        abortSignal,
      }),
    signal,
  );
  return pageOf(
    (output.DatabaseList ?? []).flatMap(({ Name, Description }) => {
      const name = text(Name);
      return name === undefined ? [] : [withValues<DatabaseChoice>({ name }, { description: text(Description) })];
    }),
    output.NextToken,
  );
}

export async function getTables(
  endpoint: string,
  { catalogId, database }: TableScope,
  token: string | undefined,
  signal: AbortSignal,
  pageSize = CHOICE_PAGE_SIZE,
): Promise<TokenPage<TableChoice>> {
  const output = await sendGlue(
    endpoint,
    GET_TABLES,
    (client, abortSignal) =>
      client.send(
        new GetTablesCommand({ ...catalogInput(catalogId), DatabaseName: database, ...pageInput(token, pageSize) }),
        { abortSignal },
      ),
    signal,
  );
  return pageOf(
    (output.TableList ?? []).flatMap(({ Name, TableType, StorageDescriptor }) => {
      const name = text(Name);
      if (name === undefined) return [];
      const columns = (StorageDescriptor?.Columns ?? []).flatMap((column) => {
        const columnName = text(column.Name);
        return columnName === undefined
          ? []
          : [withValues<ColumnChoice>({ name: columnName }, { type: text(column.Type) })];
      });
      return [
        withValues<TableChoice>(
          { name, columns },
          { type: text(TableType), location: text(StorageDescriptor?.Location) },
        ),
      ];
    }),
    output.NextToken,
  );
}

export async function getTableVersions(
  endpoint: string,
  { catalogId, database, table }: VersionScope,
  token: string | undefined,
  signal: AbortSignal,
  pageSize = CHOICE_PAGE_SIZE,
): Promise<TokenPage<TableVersionChoice>> {
  const output = await sendGlue(
    endpoint,
    GET_TABLE_VERSIONS,
    (client, abortSignal) =>
      client.send(
        new GetTableVersionsCommand({
          ...catalogInput(catalogId),
          DatabaseName: database,
          TableName: table,
          ...pageInput(token, pageSize),
        }),
        { abortSignal },
      ),
    signal,
  );
  return pageOf(
    (output.TableVersions ?? []).flatMap(({ VersionId, Table }) => {
      const id = text(VersionId);
      return id === undefined ? [] : [withValues<TableVersionChoice>({ id }, { table: text(Table?.Name) })];
    }),
    output.NextToken,
  );
}

function catalogSource(endpoint: string | undefined, sends: 'id' | 'arn'): ChoiceSource<CatalogChoice> {
  return {
    ...HELD,
    key: choiceKey('glue-catalogs', sends),
    endpoint,
    operation: GET_CATALOGS,
    read: async (at, _text, token, signal) => {
      const page = await getCatalogs(at, token, signal);
      // A catalog without the value the field sends cannot be chosen.
      return { ...page, items: page.items.filter((catalog) => catalog[sends] !== undefined) };
    },
    optionOf: ({ id = '', arn = '', description }) =>
      sends === 'id'
        ? { value: id, label: id, ...described(arn, description) }
        : { value: arn, label: arn, ...described(id, description) },
  };
}

/** The catalogs of a schema, by ID. */
export function catalogIdChoices(endpoint: string | undefined): ChoiceSource<CatalogChoice> {
  return catalogSource(endpoint, 'id');
}

/** The catalogs of an Iceberg destination, by ARN. The row's ID is what its databases are read by. */
export function catalogArnChoices(endpoint: string | undefined): ChoiceSource<CatalogChoice> {
  return catalogSource(endpoint, 'arn');
}

/** The databases of a catalog, by name; of the default catalog when none is given. */
export function databaseChoices(endpoint: string | undefined, scope: DatabaseScope): ChoiceSource<DatabaseChoice> {
  return {
    ...HELD,
    key: choiceKey('glue-databases', text(scope.catalogId)),
    endpoint,
    operation: GET_DATABASES,
    read: (at, _text, token, signal) => getDatabases(at, scope, token, signal),
    optionOf: ({ name, description }) => ({ value: name, label: name, ...described(description) }),
  };
}

/** The parents of a dependent choice as the form holds them, any of them still unchosen. */
export type Unchosen<T> = { [K in keyof T]?: T[K] | undefined };

/** The tables of a database, by name. Nothing is read before the database is chosen. */
export function tableChoices(endpoint: string | undefined, scope: Unchosen<TableScope>): ChoiceSource<TableChoice> {
  const catalogId = text(scope.catalogId);
  const database = text(scope.database);
  return {
    ...HELD,
    key: choiceKey('glue-tables', catalogId, database),
    endpoint,
    operation: GET_TABLES,
    ready: database !== undefined,
    read: async (at, _text, token, signal) =>
      database === undefined ? { items: [] } : getTables(at, { catalogId, database }, token, signal),
    optionOf: ({ name, type, location }) => ({ value: name, label: name, ...described(type, location) }),
  };
}

/** The columns of a table as `GetTables` returns them now. A database that no longer lists the table is a failure. */
export async function getTableColumns(
  endpoint: string,
  { table, ...scope }: VersionScope,
  signal: AbortSignal,
): Promise<ColumnChoice[]> {
  let token: string | undefined;
  do {
    const { items, next } = await getTables(endpoint, scope, token, signal);
    const found = items.find(({ name }) => name === table);
    if (found !== undefined) return found.columns;
    // A further page that comes back empty ends the list, whatever token it carries.
    token = token !== undefined && items.length === 0 ? undefined : next;
  } while (token !== undefined);
  throw new RequestError({ kind: 'other', operation: GET_TABLES, code: `Table ${table} was not found` });
}

/** The columns of an existing table, by name, in the table's order. Nothing is read before the table is chosen. */
export function columnChoices(endpoint: string | undefined, scope: Unchosen<VersionScope>): ChoiceSource<ColumnChoice> {
  const catalogId = text(scope.catalogId);
  const database = text(scope.database);
  const table = text(scope.table);
  return {
    ...HELD,
    key: choiceKey('glue-columns', catalogId, database, table),
    endpoint,
    operation: GET_TABLES,
    ready: database !== undefined && table !== undefined,
    read: async (at, _text, _token, signal) =>
      database === undefined || table === undefined
        ? { items: [] }
        : { items: await getTableColumns(at, { catalogId, database, table }, signal) },
    optionOf: ({ name, type }) => ({ value: name, label: name, ...described(type) }),
  };
}

/** The versions of a table, by ID, oldest first. Nothing is read before the table is chosen. */
export function tableVersionChoices(
  endpoint: string | undefined,
  scope: Unchosen<VersionScope>,
): ChoiceSource<TableVersionChoice> {
  const catalogId = text(scope.catalogId);
  const database = text(scope.database);
  const table = text(scope.table);
  return {
    ...HELD,
    key: choiceKey('glue-versions', catalogId, database, table),
    endpoint,
    operation: GET_TABLE_VERSIONS,
    ready: database !== undefined && table !== undefined,
    read: async (at, _text, token, signal) =>
      database === undefined || table === undefined
        ? { items: [] }
        : getTableVersions(at, { catalogId, database, table }, token, signal),
    optionOf: ({ id, table: of }) => ({ value: id, label: id, ...described(of) }),
  };
}
