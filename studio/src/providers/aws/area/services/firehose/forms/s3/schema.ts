import type { SchemaConfiguration } from '@aws-sdk/client-firehose';

import { errorsOf, groupInput, type FieldErrors } from '../common/contract';
import { dependent, dependentError, follow, scopeOf, type Dependent } from '../common/dependent';

/** The Glue table whose columns the converted records take. */
export interface SchemaDraft {
  CatalogId: string | undefined;
  DatabaseName: Dependent;
  TableName: Dependent;
  VersionId: Dependent;
  Region: string | undefined;
  RoleARN: string | undefined;
}

// Without a catalog Glue reads the default one, so a database has its parent either way.
const databaseScope = (catalog: string | undefined) => scopeOf(catalog ?? '');
const tableScope = (catalog: string | undefined, database: string | Dependent | undefined) =>
  scopeOf(catalog ?? '', database);
const versionScope = (
  catalog: string | undefined,
  database: string | Dependent | undefined,
  table: string | Dependent | undefined,
) => scopeOf(catalog ?? '', database, table);

export function schemaDraft(held: SchemaConfiguration | undefined): SchemaDraft {
  const { CatalogId, DatabaseName, TableName, VersionId, Region, RoleARN } = held ?? {};
  return {
    CatalogId,
    DatabaseName: dependent(DatabaseName, databaseScope(CatalogId)),
    TableName: dependent(TableName, tableScope(CatalogId, DatabaseName)),
    VersionId: dependent(VersionId, versionScope(CatalogId, DatabaseName, TableName)),
    Region,
    RoleARN,
  };
}

/** The draft with every level below a changed one following it. */
export function followSchema(draft: SchemaDraft, start: SchemaDraft): SchemaDraft {
  const { CatalogId } = draft;
  const DatabaseName = follow(draft.DatabaseName, databaseScope(CatalogId), start.DatabaseName);
  const TableName = follow(draft.TableName, tableScope(CatalogId, DatabaseName), start.TableName);
  const VersionId = follow(draft.VersionId, versionScope(CatalogId, DatabaseName, TableName), start.VersionId);
  return { ...draft, DatabaseName, TableName, VersionId };
}

/** The catalog as the developer reads it beside a database. */
export const catalogName = (catalog: string | undefined) => catalog ?? 'the default catalog';

/** `inUse`: the stream already converted with the starting schema, so what that lacks is not asked for. */
export function schemaErrors(draft: SchemaDraft, start: SchemaDraft, inUse: boolean): FieldErrors {
  const missing = (value: string | undefined, held: string | undefined, noun: string) =>
    value === undefined && !(inUse && held === undefined) ? `Choose ${noun}.` : undefined;
  const { CatalogId, DatabaseName, TableName, VersionId, RoleARN } = draft;
  return errorsOf({
    DatabaseName:
      dependentError(DatabaseName, 'a database', catalogName(CatalogId)) ??
      missing(DatabaseName.value, start.DatabaseName.value, 'a database'),
    TableName:
      dependentError(TableName, 'a table', DatabaseName.value) ??
      missing(TableName.value, start.TableName.value, 'a table'),
    VersionId: dependentError(VersionId, 'a table version', TableName.value),
    RoleARN: missing(RoleARN, start.RoleARN, 'a role'),
  });
}

export function schemaInput(
  { DatabaseName, TableName, VersionId, ...others }: SchemaDraft,
  held: SchemaConfiguration | undefined,
): SchemaConfiguration | undefined {
  return groupInput(held, {
    ...others,
    DatabaseName: DatabaseName.value,
    TableName: TableName.value,
    VersionId: VersionId.value,
  });
}
