import type { DestinationTableConfiguration, PartitionSpec } from '@aws-sdk/client-firehose';

import { catalogIdOfArn } from '../../choices/catalog/glue';
import { errorsOf, groupInput, same, textInput, under, type FieldErrors } from '../common/contract';
import { dependent, follow, scopeOf, type Dependent } from '../common/dependent';
import { newRowId, requiredError } from '../sources/rows';
import { textError } from '../sources/text-list';

// The tables of an Iceberg destination, in their order. A table is a chain of choices: the catalog, a database of it,
// a table of that and the columns of the table. Any change of a level runs `followCatalog` or `changeTable`, which
// carries it down the chain. A table that Glue does not hold yet has a name of its own and columns that are typed.

/** One column by name. */
export interface ColumnDraft {
  id: string;
  name: Dependent;
  /** The name as the stream returned it; empty for an added row. */
  start: Dependent;
}

export type TableNaming = 'existing' | 'new';

interface TableStart {
  held: DestinationTableConfiguration | undefined;
  DestinationDatabaseName: Dependent;
  DestinationTableName: Dependent;
}

export interface TableDraft {
  id: string;
  naming: TableNaming;
  DestinationDatabaseName: Dependent;
  /** The table chosen, kept while a new one is named. */
  DestinationTableName: Dependent;
  /** The name typed for a new table, kept while an existing one is chosen. */
  newName: string;
  UniqueKeys: readonly ColumnDraft[];
  /** The columns of the partition spec's identity. */
  Identity: readonly ColumnDraft[];
  S3ErrorOutputPrefix: string;
  start: TableStart;
}

/** The scope of the columns of a new table, which no list holds. A scope of `scopeOf` is never written like it. */
const NEW_TABLE = 'new';

function columnDrafts(names: readonly (string | undefined)[], scope: string | undefined): ColumnDraft[] {
  return names.map((name) => {
    const start = dependent(name, scope);
    return { id: newRowId(), name: start, start };
  });
}

/** `catalog` is the ARN of the destination's catalog; without one Glue's default catalog is read. */
export function tableDraft(held: DestinationTableConfiguration | undefined, catalog: string | undefined): TableDraft {
  const { DestinationDatabaseName: database, DestinationTableName: table } = held ?? {};
  const chain = {
    DestinationDatabaseName: dependent(database, scopeOf(catalog ?? '')),
    DestinationTableName: dependent(table, scopeOf(catalog ?? '', database)),
  };
  const columns = scopeOf(catalog ?? '', database, table);
  return {
    ...chain,
    id: newRowId(),
    naming: 'existing',
    newName: '',
    UniqueKeys: columnDrafts(held?.UniqueKeys ?? [], columns),
    Identity: columnDrafts(
      (held?.PartitionSpec?.Identity ?? []).map(({ SourceName }) => SourceName),
      columns,
    ),
    S3ErrorOutputPrefix: held?.S3ErrorOutputPrefix ?? '',
    start: { ...chain, held },
  };
}

export function newColumn(): ColumnDraft {
  return { id: newRowId(), name: {}, start: {} };
}

/** The column as typed for a new table. */
export function typedColumn(text: string): Dependent {
  return dependent(text, NEW_TABLE);
}

function followColumn(column: ColumnDraft, scope: string | undefined): ColumnDraft {
  const { name, start } = column;
  if (scope === name.scope) return column;
  // Any name fits a table that does not exist yet.
  if (scope === NEW_TABLE) return { ...column, name: dependent(name.value ?? name.lost, scope) };
  return { ...column, name: follow(name.value === '' ? dependent(undefined, name.scope) : name, scope, start) };
}

/** The table with every level below the catalog following the one above it. */
function followed(table: TableDraft, catalog: string | undefined): TableDraft {
  const { start } = table;
  const database = follow(table.DestinationDatabaseName, scopeOf(catalog ?? ''), start.DestinationDatabaseName);
  const name = follow(table.DestinationTableName, scopeOf(catalog ?? '', database), start.DestinationTableName);
  const columns = table.naming === 'new' ? NEW_TABLE : scopeOf(catalog ?? '', database, name);
  return {
    ...table,
    DestinationDatabaseName: database,
    DestinationTableName: name,
    UniqueKeys: table.UniqueKeys.map((column) => followColumn(column, columns)),
    Identity: table.Identity.map((column) => followColumn(column, columns)),
  };
}

/** Every table once `catalog` is the destination's catalog. */
export function followCatalog(tables: readonly TableDraft[], catalog: string | undefined): readonly TableDraft[] {
  return tables.map((table) => followed(table, catalog));
}

/** The tables with one of them changed, and what follows from it. */
export function changeTable(
  tables: readonly TableDraft[],
  id: string,
  update: (table: TableDraft) => TableDraft,
  catalog: string | undefined,
): readonly TableDraft[] {
  return tables.map((table) => (table.id === id ? followed(update(table), catalog) : table));
}

/** The tables once no new one may be named: each goes back to the choice of an existing one. */
export function onlyExisting(tables: readonly TableDraft[], catalog: string | undefined): readonly TableDraft[] {
  return tables.map((table) => (table.naming === 'new' ? followed({ ...table, naming: 'existing' }, catalog) : table));
}

/** The catalog as a sentence names it. */
export function catalogName(catalog: string | undefined): string {
  return catalog === undefined ? 'the default catalog' : `catalog ${catalogIdOfArn(catalog) ?? catalog}`;
}

const MAX_NAME = 255;
export const TABLE_NAME_GUIDANCE = `1–${String(MAX_NAME)} characters. Use letters, digits, periods or underscores.`;
export const COLUMN_LIMITS = { max: 1024, noSpaces: true };
const MAX_PREFIX = 1024;

function newNameError(name: string): string | undefined {
  if (name === '') return 'Enter a table name.';
  if (!/^[A-Za-z0-9._]+$/.test(name)) return 'Use letters, digits, periods or underscores.';
  return name.length > MAX_NAME ? `Use up to ${String(MAX_NAME)} characters.` : undefined;
}

function columnErrors(columns: readonly ColumnDraft[], table: TableDraft): FieldErrors {
  return errorsOf(
    Object.fromEntries(
      columns.map(({ name }, index) => [
        String(index),
        table.naming === 'new'
          ? textError(name.value ?? '', COLUMN_LIMITS)
          : requiredError(name, 'a column', table.DestinationTableName.value),
      ]),
    ),
  );
}

export function tableErrors(table: TableDraft, catalog: string | undefined): FieldErrors {
  const { DestinationDatabaseName: database, S3ErrorOutputPrefix: prefix, start } = table;
  return {
    ...errorsOf({
      DestinationDatabaseName: requiredError(database, 'a database', catalogName(catalog)),
      DestinationTableName:
        table.naming === 'new'
          ? newNameError(table.newName)
          : requiredError(table.DestinationTableName, 'a table', database.value),
    }),
    ...under('UniqueKeys', columnErrors(table.UniqueKeys, table)),
    ...under('PartitionSpec.Identity', columnErrors(table.Identity, table)),
    ...errorsOf({
      S3ErrorOutputPrefix:
        prefix.length > MAX_PREFIX && prefix !== start.held?.S3ErrorOutputPrefix
          ? `Use up to ${String(MAX_PREFIX)} characters.`
          : undefined,
    }),
  };
}

const namesOf = (columns: readonly ColumnDraft[]) => columns.map(({ name }) => name.value ?? '');

function keysInput(columns: readonly ColumnDraft[], held: string[] | undefined): string[] | undefined {
  const names = namesOf(columns);
  if (same(names, held ?? [])) return held;
  return names.length === 0 ? undefined : names;
}

function partitionInput(columns: readonly ColumnDraft[], held: PartitionSpec | undefined): PartitionSpec | undefined {
  const identity = namesOf(columns).map((SourceName) => ({ SourceName }));
  if (same(identity, held?.Identity ?? [])) return held;
  return identity.length === 0 ? undefined : { ...held, Identity: identity };
}

/** The table as the list holds it. An emptied list of columns is left out: the emulator replaces the whole table. */
export function tableInput(table: TableDraft): DestinationTableConfiguration {
  const { held } = table.start;
  const names = {
    DestinationDatabaseName: table.DestinationDatabaseName.value,
    DestinationTableName: table.naming === 'new' ? table.newName : table.DestinationTableName.value,
  };
  return {
    ...names,
    ...groupInput<DestinationTableConfiguration>(held, {
      ...names,
      UniqueKeys: keysInput(table.UniqueKeys, held?.UniqueKeys),
      PartitionSpec: partitionInput(table.Identity, held?.PartitionSpec),
      S3ErrorOutputPrefix: textInput(table.S3ErrorOutputPrefix, held?.S3ErrorOutputPrefix),
    }),
  };
}
