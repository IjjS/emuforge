import {
  ProcessorType,
  type CatalogConfiguration,
  type IcebergDestinationConfiguration,
  type IcebergDestinationDescription,
  type IcebergDestinationUpdate,
} from '@aws-sdk/client-firehose';

import { changed, errorsOf, groupInput, under, type FieldErrors } from '../common/contract';
import {
  BUFFERING_LIMITS,
  bufferingDraft,
  bufferingErrors,
  bufferingInput,
  loggingDraft,
  loggingErrors,
  loggingInput,
  retryDraft,
  retryErrors,
  retryInput,
  type BufferingDraft,
  type LoggingDraft,
  type RetryDraft,
} from '../common/groups';
import { processingDraft, processingErrors, processingInput, type ProcessingDraft } from '../common/processing';
import { s3Configuration, s3Draft, s3Errors, type S3Draft } from '../common/s3';
import { followCatalog, onlyExisting, tableDraft, tableErrors, tableInput, type TableDraft } from './tables';

// An Iceberg destination, for a create and an edit (the contract: ../common/contract.ts). Its S3 backup mode has one
// value the emulator takes, which a create gets by itself and an update keeps, so the mode is never sent.

/** The S3 URI of the warehouse as its bucket and the path within it. */
export interface WarehouseDraft {
  bucket: string | undefined;
  path: string;
}

interface SwitchDraft {
  Enabled: boolean | undefined;
}

export interface IcebergDraft {
  RoleARN: string | undefined;
  CatalogConfiguration: { CatalogARN: string | undefined; WarehouseLocation: WarehouseDraft };
  AppendOnly: boolean | undefined;
  SchemaEvolutionConfiguration: SwitchDraft;
  TableCreationConfiguration: SwitchDraft;
  DestinationTableConfigurationList: readonly TableDraft[];
  ProcessingConfiguration: ProcessingDraft;
  S3Configuration: S3Draft;
  BufferingHints: BufferingDraft;
  RetryOptions: RetryDraft;
  CloudWatchLoggingOptions: LoggingDraft;
}

function warehouseDraft(held: string | undefined): WarehouseDraft {
  const [, bucket = '', path = ''] = /^s3:\/\/([^/]*)(?:\/([^]*))?$/.exec(held ?? '') ?? [];
  return { bucket: bucket === '' ? undefined : bucket, path };
}

/** A new destination starts with one table, which every stream without a selecting processor needs. */
export function icebergDraft(held?: IcebergDestinationDescription): IcebergDraft {
  const catalog = held?.CatalogConfiguration?.CatalogARN;
  const tables = held === undefined ? [undefined] : (held.DestinationTableConfigurationList ?? []);
  return {
    RoleARN: held?.RoleARN,
    CatalogConfiguration: {
      CatalogARN: catalog,
      WarehouseLocation: warehouseDraft(held?.CatalogConfiguration?.WarehouseLocation),
    },
    AppendOnly: held?.AppendOnly,
    SchemaEvolutionConfiguration: { Enabled: held?.SchemaEvolutionConfiguration?.Enabled },
    TableCreationConfiguration: { Enabled: held?.TableCreationConfiguration?.Enabled },
    DestinationTableConfigurationList: tables.map((table) => tableDraft(table, catalog)),
    ProcessingConfiguration: processingDraft(held?.ProcessingConfiguration),
    S3Configuration: s3Draft(held?.S3DestinationDescription),
    BufferingHints: bufferingDraft(held?.BufferingHints),
    RetryOptions: retryDraft(held?.RetryOptions),
    CloudWatchLoggingOptions: loggingDraft(held?.CloudWatchLoggingOptions),
  };
}

/** The draft under another catalog, with what each table holds of it. */
export function withCatalog(draft: IcebergDraft, CatalogARN: string | undefined): IcebergDraft {
  return {
    ...draft,
    CatalogConfiguration: { ...draft.CatalogConfiguration, CatalogARN },
    DestinationTableConfigurationList: followCatalog(draft.DestinationTableConfigurationList, CatalogARN),
  };
}

/** The draft with table creation set. A new table can be named only while it is on. */
export function withTableCreation(draft: IcebergDraft, Enabled: boolean | undefined): IcebergDraft {
  const tables = draft.DestinationTableConfigurationList;
  return {
    ...draft,
    TableCreationConfiguration: { Enabled },
    DestinationTableConfigurationList:
      Enabled === true ? tables : onlyExisting(tables, draft.CatalogConfiguration.CatalogARN),
  };
}

const MAX_LOCATION = 2048;
export const WAREHOUSE_GUIDANCE = `Sent as s3://bucket/path, up to ${String(MAX_LOCATION)} characters in all.`;

function location({ bucket, path }: WarehouseDraft): string | undefined {
  return bucket === undefined ? undefined : `s3://${bucket}${path === '' ? '' : `/${path}`}`;
}

/** The URI as held while neither part changed: "s3://bucket" and "s3://bucket/" have the same parts. */
function warehouseInput(draft: WarehouseDraft, held: string | undefined): string | undefined {
  const start = warehouseDraft(held);
  return draft.bucket === start.bucket && draft.path === start.path ? held : location(draft);
}

function warehouseErrors(draft: WarehouseDraft, start: WarehouseDraft): FieldErrors {
  if (draft.bucket === start.bucket && draft.path === start.path) return {};
  return errorsOf({
    WarehouseLocation: draft.bucket === undefined && draft.path !== '' ? 'Choose a bucket for the path.' : undefined,
    'WarehouseLocation.path':
      (location(draft) ?? '').length > MAX_LOCATION
        ? `Use up to ${String(MAX_LOCATION)} characters for the whole location.`
        : undefined,
  });
}

export const TABLES_GUIDANCE = 'Choose one table unless a Lambda or metadata extraction processor selects tables.';

/** Whether a processor names the table of each record. The emulator counts one that is switched off too. */
export function selectsTables({ Processors }: ProcessingDraft): boolean {
  return Processors.some(({ Type }) => Type === ProcessorType.Lambda || Type === ProcessorType.MetadataExtraction);
}

function tablesError(draft: IcebergDraft): string | undefined {
  const count = draft.DestinationTableConfigurationList.length;
  return count === 1 || selectsTables(draft.ProcessingConfiguration) ? undefined : TABLES_GUIDANCE;
}

/** The errors in the order of the fields. */
export function icebergErrors(draft: IcebergDraft, start: IcebergDraft): FieldErrors {
  const { CatalogARN, WarehouseLocation } = draft.CatalogConfiguration;
  const tables = draft.DestinationTableConfigurationList.map((table, index) =>
    under(`DestinationTableConfigurationList.${String(index)}`, tableErrors(table, CatalogARN)),
  );
  return {
    ...errorsOf({ RoleARN: draft.RoleARN === undefined ? 'Choose a role.' : undefined }),
    ...under('CatalogConfiguration', warehouseErrors(WarehouseLocation, start.CatalogConfiguration.WarehouseLocation)),
    ...(Object.assign({}, ...tables) as FieldErrors),
    ...errorsOf({ DestinationTableConfigurationList: tablesError(draft) }),
    ...under('ProcessingConfiguration', processingErrors(draft.ProcessingConfiguration)),
    ...under('S3Configuration', s3Errors(draft.S3Configuration, start.S3Configuration)),
    ...under('BufferingHints', bufferingErrors(draft.BufferingHints, start.BufferingHints, BUFFERING_LIMITS.iceberg)),
    ...under('RetryOptions', retryErrors(draft.RetryOptions, start.RetryOptions)),
    ...under('CloudWatchLoggingOptions', loggingErrors(draft.CloudWatchLoggingOptions)),
  };
}

function icebergMembers(draft: IcebergDraft, held: IcebergDestinationDescription | undefined) {
  const { CatalogARN, WarehouseLocation } = draft.CatalogConfiguration;
  const heldTables = held?.DestinationTableConfigurationList;
  const tables = draft.DestinationTableConfigurationList;
  return {
    RoleARN: draft.RoleARN,
    CatalogConfiguration: groupInput<CatalogConfiguration>(held?.CatalogConfiguration, {
      CatalogARN,
      WarehouseLocation: warehouseInput(WarehouseLocation, held?.CatalogConfiguration?.WarehouseLocation),
    }),
    AppendOnly: draft.AppendOnly,
    SchemaEvolutionConfiguration: groupInput(held?.SchemaEvolutionConfiguration, draft.SchemaEvolutionConfiguration),
    TableCreationConfiguration: groupInput(held?.TableCreationConfiguration, draft.TableCreationConfiguration),
    DestinationTableConfigurationList:
      tables.length === 0 && heldTables === undefined ? undefined : tables.map(tableInput),
    ProcessingConfiguration: processingInput(draft.ProcessingConfiguration, held?.ProcessingConfiguration),
    S3Configuration: s3Configuration(draft.S3Configuration, held?.S3DestinationDescription),
    BufferingHints: bufferingInput(draft.BufferingHints, held?.BufferingHints),
    RetryOptions: retryInput(draft.RetryOptions, held?.RetryOptions),
    CloudWatchLoggingOptions: loggingInput(draft.CloudWatchLoggingOptions, held?.CloudWatchLoggingOptions),
  } satisfies IcebergDestinationUpdate;
}

/** The whole destination, for a create. */
export function icebergConfiguration(draft: IcebergDraft): IcebergDestinationConfiguration {
  const { RoleARN, CatalogConfiguration, S3Configuration, ...others } = icebergMembers(draft, undefined);
  return {
    RoleARN,
    // Needed by the API, and taken without a catalog.
    CatalogConfiguration: CatalogConfiguration ?? {},
    S3Configuration,
    ...groupInput<Partial<IcebergDestinationConfiguration>>(undefined, others),
  };
}

/**
 * The members that differ, each whole: S3 too, which an Iceberg update replaces. `undefined` when none does. A held
 * append mode goes beside them, since the emulator refuses an update that leaves it out.
 */
export function icebergUpdate(
  draft: IcebergDraft,
  held: IcebergDestinationDescription,
): IcebergDestinationUpdate | undefined {
  const start = icebergMembers(icebergDraft(held), held);
  const update = groupInput<IcebergDestinationUpdate>(
    undefined,
    Object.fromEntries(
      Object.entries(icebergMembers(draft, held)).map(([key, value]) => [
        key,
        changed<unknown>(value, start[key as keyof typeof start]),
      ]),
    ),
  );
  return update !== undefined && held.AppendOnly === true ? { ...update, AppendOnly: true } : update;
}
