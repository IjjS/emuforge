import {
  Connectivity,
  DatabaseType,
  DeliveryStreamType,
  SSLMode,
  type CreateDeliveryStreamInput,
  type DatabaseSourceConfiguration,
  type DirectPutSourceConfiguration,
  type KinesisStreamSourceConfiguration,
  type MSKSourceConfiguration,
} from '@aws-sdk/client-firehose';

import { sourceLabel } from '../../pages/list/labels';
import {
  errorsOf,
  groupInput,
  numberError,
  numberInput,
  under,
  type FieldErrors,
  type NumberLimits,
} from '../common/contract';
import { scopeOf, type Dependent } from '../common/dependent';
import { secretsDraft, secretsErrors, secretsInput, type SecretsDraft } from '../common/groups';
import { fixedOptions } from '../common/options';
import { requiredError } from './rows';
import { textListErrors, textListInput, type TextLimits, type TextListDraft } from './text-list';

// Where a delivery stream takes its records from. A source is given when the stream is created and no operation
// changes it, so these groups of the contract (../common/contract.ts) have no held value: a draft starts empty and
// `<group>Input(draft)` is what a create sends.

/** The member of a create that carries a destination: "IcebergDestinationConfiguration". */
export type DestinationMember = Extract<keyof CreateDeliveryStreamInput, `${string}DestinationConfiguration`>;

/** Labelled as the list and the detail page name a source, with the value sent in the description. */
export const SOURCE_TYPES = fixedOptions<DeliveryStreamType>({
  [DeliveryStreamType.DirectPut]:
    'Sends DirectPut. Takes the records sent to the stream with PutRecord and PutRecordBatch.',
  [DeliveryStreamType.KinesisStreamAsSource]:
    'Sends KinesisStreamAsSource. Names a Kinesis data stream to read the records from.',
  [DeliveryStreamType.MSKAsSource]: 'Sends MSKAsSource. Names a topic of an MSK cluster to read the records from.',
  [DeliveryStreamType.DatabaseAsSource]:
    'Sends DatabaseAsSource. Names a MySQL or PostgreSQL database to read changes from. Needs an Iceberg destination.',
}).map((option) => ({ ...option, label: sourceLabel(option.value) }));

export const CONNECTIVITIES = fixedOptions<Connectivity>({
  [Connectivity.PRIVATE]: 'Asks for the private bootstrap brokers of the cluster.',
  [Connectivity.PUBLIC]: 'Asks for the public bootstrap brokers of the cluster.',
});

export const DATABASE_TYPES = fixedOptions<DatabaseType>({
  [DatabaseType.MySQL]: 'Names MySQL as the engine of the database.',
  [DatabaseType.PostgreSQL]: 'Names PostgreSQL as the engine of the database.',
});

export const SSL_MODES = fixedOptions<SSLMode>({
  [SSLMode.Enabled]: 'Asks for SSL on the connection to the database.',
  [SSLMode.Disabled]: 'Asks for a connection to the database without SSL.',
});

/** Whether a stream of this source can have the destination: the emulator refuses a database with any but Iceberg. */
export function takesDestination(type: DeliveryStreamType | undefined, destination: DestinationMember): boolean {
  return type !== DeliveryStreamType.DatabaseAsSource || destination === 'IcebergDestinationConfiguration';
}

export const DATABASE_DESTINATION = 'A database source needs an Iceberg destination.';

export const THROUGHPUT_LIMITS: NumberLimits = { min: 1, max: 100, unit: 'MB per second' };

export type DirectPutDraft = Record<keyof DirectPutSourceConfiguration, string>;

export function directPutErrors({ ThroughputHintInMBs }: DirectPutDraft): FieldErrors {
  return errorsOf({ ThroughputHintInMBs: numberError(ThroughputHintInMBs, '', THROUGHPUT_LIMITS) });
}

export function directPutInput(draft: DirectPutDraft): DirectPutSourceConfiguration | undefined {
  return groupInput<DirectPutSourceConfiguration>(undefined, {
    ThroughputHintInMBs: numberInput(draft.ThroughputHintInMBs),
  });
}

export interface KinesisDraft {
  KinesisStreamARN: string | undefined;
  RoleARN: string | undefined;
}

export function kinesisErrors({ KinesisStreamARN, RoleARN }: KinesisDraft): FieldErrors {
  return errorsOf({
    KinesisStreamARN: KinesisStreamARN === undefined ? 'Choose a Kinesis data stream.' : undefined,
    RoleARN: RoleARN === undefined ? 'Choose a role.' : undefined,
  });
}

export function kinesisInput({ KinesisStreamARN, RoleARN }: KinesisDraft): KinesisStreamSourceConfiguration {
  return { KinesisStreamARN, RoleARN };
}

/** A date and a time of day in UTC, as typed. */
export interface UtcTimeDraft {
  date: string;
  time: string;
}

/** The moment typed; `undefined` when nothing is, `'invalid'` for half of one or one no calendar has. */
export function utcTime({ date, time }: UtcTimeDraft): Date | 'invalid' | undefined {
  if (date === '' && time === '') return undefined;
  const clock = /^\d{2}:\d{2}$/.test(time) ? `${time}:00` : time;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}:\d{2}$/.test(clock)) return 'invalid';
  const moment = new Date(`${date}T${clock}Z`);
  // `Date` moves a day or an hour that does not exist to the next one that does.
  return !Number.isNaN(moment.getTime()) && moment.toISOString() === `${date}T${clock}.000Z` ? moment : 'invalid';
}

export interface MskDraft {
  MSKClusterARN: string | undefined;
  TopicName: Dependent;
  AuthenticationConfiguration: { RoleARN: string | undefined; Connectivity: Connectivity | undefined };
  ReadFromTimestamp: UtcTimeDraft;
}

/** The scope of a topic. */
export function clusterScope(clusterArn: string | undefined): string | undefined {
  return scopeOf(clusterArn);
}

/** The cluster's name as its ARN gives it, for the sentences about its topics. */
export function clusterName(clusterArn: string | undefined): string | undefined {
  return /:cluster\/([^/]+)/.exec(clusterArn ?? '')?.[1] ?? clusterArn;
}

export function mskErrors(draft: MskDraft): FieldErrors {
  const { RoleARN, Connectivity: connectivity } = draft.AuthenticationConfiguration;
  return errorsOf({
    MSKClusterARN: draft.MSKClusterARN === undefined ? 'Choose an MSK cluster.' : undefined,
    TopicName: requiredError(draft.TopicName, 'a topic', clusterName(draft.MSKClusterARN)),
    'AuthenticationConfiguration.RoleARN': RoleARN === undefined ? 'Choose a role.' : undefined,
    'AuthenticationConfiguration.Connectivity': connectivity === undefined ? 'Choose a connectivity.' : undefined,
    ReadFromTimestamp:
      utcTime(draft.ReadFromTimestamp) === 'invalid' ? 'Enter a valid date and time, or leave both empty.' : undefined,
  });
}

export function mskInput(draft: MskDraft): MSKSourceConfiguration {
  const { RoleARN, Connectivity: connectivity } = draft.AuthenticationConfiguration;
  const from = utcTime(draft.ReadFromTimestamp);
  return {
    MSKClusterARN: draft.MSKClusterARN,
    TopicName: draft.TopicName.value,
    AuthenticationConfiguration: { RoleARN, Connectivity: connectivity },
    ...(from instanceof Date && { ReadFromTimestamp: from }),
  };
}

export interface PatternsDraft {
  Include: TextListDraft;
  Exclude: TextListDraft;
}

export interface DatabaseDraft {
  Type: DatabaseType | undefined;
  Endpoint: string;
  Port: string;
  SSLMode: SSLMode | undefined;
  Databases: PatternsDraft;
  Tables: PatternsDraft;
  Columns: PatternsDraft;
  SurrogateKeys: TextListDraft;
  SnapshotWatermarkTable: string;
  SecretsManagerConfiguration: SecretsDraft;
  VpcEndpointServiceName: string | undefined;
}

const PORT_LIMITS: NumberLimits = { min: 0, max: 65535, unit: '', required: true };
export const PORT_GUIDANCE = `A whole number from ${String(PORT_LIMITS.min)} to ${String(PORT_LIMITS.max)}.`;

const ENDPOINT_MAX = 255;
export const ENDPOINT_GUIDANCE = `1–${String(ENDPOINT_MAX)} characters, not spaces alone.`;

/** How long a name of each kind may be, by the API's model. */
export const PATTERN_LIMITS = {
  Databases: { max: 64 },
  Tables: { max: 129 },
  Columns: { max: 194 },
  SurrogateKeys: { max: 1024, noSpaces: true },
} as const satisfies Record<string, TextLimits>;
export const WATERMARK_GUIDANCE = `1–${String(PATTERN_LIMITS.Tables.max)} characters.`;

function endpointError(text: string): string | undefined {
  if (text.trim() === '') return 'Enter the endpoint of the database.';
  return text.length > ENDPOINT_MAX ? `Use up to ${String(ENDPOINT_MAX)} characters.` : undefined;
}

function watermarkError(text: string): string | undefined {
  if (text === '') return 'Enter the name of the watermark table.';
  const { max } = PATTERN_LIMITS.Tables;
  return text.length > max ? `Use up to ${String(max)} characters.` : undefined;
}

function patternsErrors({ Include, Exclude }: PatternsDraft, limits: TextLimits): FieldErrors {
  return { ...under('Include', textListErrors(Include, limits)), ...under('Exclude', textListErrors(Exclude, limits)) };
}

/** The errors in the order of the fields. */
export function databaseErrors(draft: DatabaseDraft): FieldErrors {
  return {
    ...errorsOf({
      Type: draft.Type === undefined ? 'Choose a database type.' : undefined,
      Endpoint: endpointError(draft.Endpoint),
      Port: numberError(draft.Port, '', PORT_LIMITS),
      VpcEndpointServiceName: draft.VpcEndpointServiceName === undefined ? 'Choose an endpoint service.' : undefined,
    }),
    ...under('SecretsManagerConfiguration', secretsErrors(draft.SecretsManagerConfiguration, { required: true })),
    ...errorsOf({ SnapshotWatermarkTable: watermarkError(draft.SnapshotWatermarkTable) }),
    ...under('Databases', patternsErrors(draft.Databases, PATTERN_LIMITS.Databases)),
    ...under('Tables', patternsErrors(draft.Tables, PATTERN_LIMITS.Tables)),
    ...under('Columns', patternsErrors(draft.Columns, PATTERN_LIMITS.Columns)),
    ...under('SurrogateKeys', textListErrors(draft.SurrogateKeys, PATTERN_LIMITS.SurrogateKeys)),
  };
}

function patternsInput({ Include, Exclude }: PatternsDraft) {
  return groupInput<{ Include?: string[] | undefined; Exclude?: string[] | undefined }>(undefined, {
    Include: textListInput(Include),
    Exclude: textListInput(Exclude),
  });
}

export function databaseInput(draft: DatabaseDraft): DatabaseSourceConfiguration {
  const columns = patternsInput(draft.Columns);
  const keys = textListInput(draft.SurrogateKeys);
  return {
    Type: draft.Type,
    Endpoint: draft.Endpoint,
    Port: numberInput(draft.Port),
    ...(draft.SSLMode !== undefined && { SSLMode: draft.SSLMode }),
    // The API needs both of these and takes them without a pattern.
    Databases: patternsInput(draft.Databases) ?? {},
    Tables: patternsInput(draft.Tables) ?? {},
    ...(columns !== undefined && { Columns: columns }),
    ...(keys !== undefined && { SurrogateKeys: keys }),
    SnapshotWatermarkTable: draft.SnapshotWatermarkTable,
    DatabaseSourceAuthenticationConfiguration: {
      SecretsManagerConfiguration: secretsInput(draft.SecretsManagerConfiguration, undefined),
    },
    DatabaseSourceVPCConfiguration: { VpcEndpointServiceName: draft.VpcEndpointServiceName },
  };
}

/** The source's type with the settings of every type, so those of one are there again when it is chosen again. */
export interface SourceDraft {
  DeliveryStreamType: DeliveryStreamType | undefined;
  DirectPutSourceConfiguration: DirectPutDraft;
  KinesisStreamSourceConfiguration: KinesisDraft;
  MSKSourceConfiguration: MskDraft;
  DatabaseSourceConfiguration: DatabaseDraft;
}

export function sourceDraft(): SourceDraft {
  const patterns: PatternsDraft = { Include: [], Exclude: [] };
  return {
    DeliveryStreamType: undefined,
    DirectPutSourceConfiguration: { ThroughputHintInMBs: '' },
    KinesisStreamSourceConfiguration: { KinesisStreamARN: undefined, RoleARN: undefined },
    MSKSourceConfiguration: {
      MSKClusterARN: undefined,
      TopicName: {},
      AuthenticationConfiguration: { RoleARN: undefined, Connectivity: undefined },
      ReadFromTimestamp: { date: '', time: '' },
    },
    DatabaseSourceConfiguration: {
      Type: undefined,
      Endpoint: '',
      Port: '',
      SSLMode: undefined,
      Databases: patterns,
      Tables: patterns,
      Columns: patterns,
      SurrogateKeys: [],
      SnapshotWatermarkTable: '',
      SecretsManagerConfiguration: secretsDraft(undefined),
      VpcEndpointServiceName: undefined,
    },
  };
}

/** The errors of the chosen type alone. Give the destination the form holds to refuse one the source cannot have. */
export function sourceErrors(draft: SourceDraft, destination?: DestinationMember): FieldErrors {
  const type = draft.DeliveryStreamType;
  const typeErrors = errorsOf({
    DeliveryStreamType:
      type === undefined
        ? 'Choose a source.'
        : destination !== undefined && !takesDestination(type, destination)
          ? DATABASE_DESTINATION
          : undefined,
  });
  switch (type) {
    case undefined:
      return typeErrors;
    case DeliveryStreamType.DirectPut:
      return under('DirectPutSourceConfiguration', directPutErrors(draft.DirectPutSourceConfiguration));
    case DeliveryStreamType.KinesisStreamAsSource:
      return under('KinesisStreamSourceConfiguration', kinesisErrors(draft.KinesisStreamSourceConfiguration));
    case DeliveryStreamType.MSKAsSource:
      return under('MSKSourceConfiguration', mskErrors(draft.MSKSourceConfiguration));
    case DeliveryStreamType.DatabaseAsSource:
      return {
        ...typeErrors,
        ...under('DatabaseSourceConfiguration', databaseErrors(draft.DatabaseSourceConfiguration)),
      };
  }
}

export type SourceInput = Pick<
  CreateDeliveryStreamInput,
  | 'DeliveryStreamType'
  | 'DirectPutSourceConfiguration'
  | 'KinesisStreamSourceConfiguration'
  | 'MSKSourceConfiguration'
  | 'DatabaseSourceConfiguration'
>;

/** The type and its own configuration. The emulator drops another type's without a word, so none is sent. */
export function sourceInput(draft: SourceDraft): SourceInput {
  const type = draft.DeliveryStreamType;
  switch (type) {
    case undefined:
      return {};
    case DeliveryStreamType.DirectPut: {
      const hint = directPutInput(draft.DirectPutSourceConfiguration);
      return { DeliveryStreamType: type, ...(hint !== undefined && { DirectPutSourceConfiguration: hint }) };
    }
    case DeliveryStreamType.KinesisStreamAsSource:
      return {
        DeliveryStreamType: type,
        KinesisStreamSourceConfiguration: kinesisInput(draft.KinesisStreamSourceConfiguration),
      };
    case DeliveryStreamType.MSKAsSource:
      return { DeliveryStreamType: type, MSKSourceConfiguration: mskInput(draft.MSKSourceConfiguration) };
    case DeliveryStreamType.DatabaseAsSource:
      return {
        DeliveryStreamType: type,
        DatabaseSourceConfiguration: databaseInput(draft.DatabaseSourceConfiguration),
      };
  }
}
