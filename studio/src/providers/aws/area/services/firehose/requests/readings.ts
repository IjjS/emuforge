import type {
  CreateDeliveryStreamInput,
  DeliveryStreamEncryptionConfiguration,
  DestinationDescription,
  ExtendedS3DestinationDescription,
  ProcessingConfiguration,
  S3DestinationDescription,
  UpdateDestinationInput,
} from '@aws-sdk/client-firehose';

import type { StreamDescription } from './streams';

// What the screens decide from a description. Request checks apply these to real answers.

export const SOURCE_TYPES = [
  'DirectPut',
  'KinesisStreamAsSource',
  'MSKAsSource',
  'DatabaseAsSource',
] as const satisfies readonly StreamDescription['DeliveryStreamType'][];

interface FamilyMembers {
  description: keyof DestinationDescription;
  configuration: keyof CreateDeliveryStreamInput;
  update: keyof UpdateDestinationInput;
}

/** Each kind of destination with the member that describes, creates and updates it. */
export const DESTINATION_FAMILIES = {
  S3: {
    description: 'ExtendedS3DestinationDescription',
    configuration: 'ExtendedS3DestinationConfiguration',
    update: 'ExtendedS3DestinationUpdate',
  },
  Redshift: {
    description: 'RedshiftDestinationDescription',
    configuration: 'RedshiftDestinationConfiguration',
    update: 'RedshiftDestinationUpdate',
  },
  Elasticsearch: {
    description: 'ElasticsearchDestinationDescription',
    configuration: 'ElasticsearchDestinationConfiguration',
    update: 'ElasticsearchDestinationUpdate',
  },
  OpenSearch: {
    description: 'AmazonopensearchserviceDestinationDescription',
    configuration: 'AmazonopensearchserviceDestinationConfiguration',
    update: 'AmazonopensearchserviceDestinationUpdate',
  },
  OpenSearchServerless: {
    description: 'AmazonOpenSearchServerlessDestinationDescription',
    configuration: 'AmazonOpenSearchServerlessDestinationConfiguration',
    update: 'AmazonOpenSearchServerlessDestinationUpdate',
  },
  Splunk: {
    description: 'SplunkDestinationDescription',
    configuration: 'SplunkDestinationConfiguration',
    update: 'SplunkDestinationUpdate',
  },
  HttpEndpoint: {
    description: 'HttpEndpointDestinationDescription',
    configuration: 'HttpEndpointDestinationConfiguration',
    update: 'HttpEndpointDestinationUpdate',
  },
  Snowflake: {
    description: 'SnowflakeDestinationDescription',
    configuration: 'SnowflakeDestinationConfiguration',
    update: 'SnowflakeDestinationUpdate',
  },
  Iceberg: {
    description: 'IcebergDestinationDescription',
    configuration: 'IcebergDestinationConfiguration',
    update: 'IcebergDestinationUpdate',
  },
} as const satisfies Record<string, FamilyMembers>;

export type DestinationKind = keyof typeof DESTINATION_FAMILIES;

type OtherKind = Exclude<DestinationKind, 'S3'>;

type SettingsOf<Kind extends DestinationKind> = NonNullable<
  DestinationDescription[(typeof DESTINATION_FAMILIES)[Kind]['description']]
>;

export interface S3Destination {
  kind: 'S3';
  /** The extended settings, or the basic ones when only those were returned. */
  settings: ExtendedS3DestinationDescription;
  /** The members the basic description gives another value, or gives alone. Empty when the two agree. */
  distinctBasic: Partial<S3DestinationDescription>;
}

/** A destination's one kind and that kind's settings as returned. */
export type DestinationSettings =
  S3Destination | { [Kind in OtherKind]: { kind: Kind; settings: SettingsOf<Kind> } }[OtherKind];

function sameValue(one: unknown, other: unknown): boolean {
  if (Object.is(one, other)) return true;
  if (typeof one !== 'object' || typeof other !== 'object' || one === null || other === null) return false;
  if (Array.isArray(one) !== Array.isArray(other)) return false;
  const members = new Set([...Object.keys(one), ...Object.keys(other)]);
  return [...members].every((member) =>
    sameValue((one as Record<string, unknown>)[member], (other as Record<string, unknown>)[member]),
  );
}

function distinctMembers(
  basic: S3DestinationDescription,
  extended: ExtendedS3DestinationDescription,
): Partial<S3DestinationDescription> {
  return Object.fromEntries(
    Object.entries(basic).filter(
      ([member, value]) => value !== undefined && !sameValue(value, extended[member as keyof S3DestinationDescription]),
    ),
  );
}

/**
 * The kind of a destination from its own description, never from an S3 location nested in it. `undefined` when it
 * describes no known kind, or more than one.
 */
export function destinationSettings(destination: DestinationDescription): DestinationSettings | undefined {
  const { S3DestinationDescription: basic, ExtendedS3DestinationDescription: extended } = destination;
  const found: DestinationSettings[] = [];
  const s3 = extended ?? basic;
  if (s3 !== undefined) {
    found.push({
      kind: 'S3',
      settings: s3,
      distinctBasic: basic !== undefined && extended !== undefined ? distinctMembers(basic, extended) : {},
    });
  }
  for (const [kind, { description }] of Object.entries(DESTINATION_FAMILIES)) {
    const settings = destination[description];
    if (kind !== 'S3' && settings !== undefined) found.push({ kind, settings } as DestinationSettings);
  }
  return found.length === 1 ? found[0] : undefined;
}

export function destinationById(stream: StreamDescription, destinationId: string): DestinationDescription | undefined {
  return stream.Destinations?.find(({ DestinationId }) => DestinationId === destinationId);
}

export interface StreamSummary {
  /** The name the list gave, which identifies the row. */
  name: string;
  status: string | undefined;
  sourceType: string | undefined;
  /** The kind of each destination in order, `undefined` for one that cannot be told. */
  destinationKinds: (DestinationKind | undefined)[];
  createdAt: Date | undefined;
}

export function streamSummary(stream: StreamDescription): StreamSummary {
  return {
    name: stream.DeliveryStreamName,
    status: stream.DeliveryStreamStatus,
    sourceType: stream.DeliveryStreamType,
    destinationKinds: (stream.Destinations ?? []).map((destination) => destinationSettings(destination)?.kind),
    createdAt: stream.CreateTimestamp,
  };
}

export type RecordOperation = 'PutRecord' | 'PutRecordBatch';

const NO_OPERATIONS: readonly RecordOperation[] = [];
const BATCH_ONLY: readonly RecordOperation[] = ['PutRecordBatch'];
const BOTH_OPERATIONS: readonly RecordOperation[] = ['PutRecord', 'PutRecordBatch'];

/** The value the emulator reads as a line break: a backslash and the letter n, not a line break itself. */
const LINE_DELIMITER = String.raw`\n`;

function onlyAppendsDelimiter(processors: ProcessingConfiguration['Processors']): boolean {
  const [processor, ...otherProcessors] = processors ?? [];
  const [parameter, ...otherParameters] = processor?.Parameters ?? [];
  return (
    otherProcessors.length === 0 &&
    otherParameters.length === 0 &&
    processor?.Type === 'AppendDelimiterToRecord' &&
    parameter?.ParameterName === 'Delimiter' &&
    parameter.ParameterValue === LINE_DELIMITER
  );
}

function throughProcessing(processing: ProcessingConfiguration | undefined): readonly RecordOperation[] {
  if (processing === undefined) return BOTH_OPERATIONS;
  if (processing.Enabled === true) return onlyAppendsDelimiter(processing.Processors) ? BATCH_ONLY : NO_OPERATIONS;
  // Turned off with processors still listed, or not saying whether it is on, is no path that was seen to deliver.
  return processing.Enabled === false && (processing.Processors ?? []).length === 0 ? BOTH_OPERATIONS : NO_OPERATIONS;
}

/**
 * The record operations a stream may be offered: those seen to deliver to a local bucket. The stream is active, takes
 * records directly and has one complete S3 destination of its own, whose settings neither convert nor partition.
 */
export function recordOperations(stream: StreamDescription): readonly RecordOperation[] {
  const [destination, ...others] = stream.Destinations ?? [];
  if (
    stream.DeliveryStreamStatus !== 'ACTIVE' ||
    stream.DeliveryStreamType !== 'DirectPut' ||
    destination?.DestinationId === undefined ||
    others.length > 0 ||
    stream.HasMoreDestinations !== false
  ) {
    return NO_OPERATIONS;
  }
  const read = destinationSettings(destination);
  if (read?.kind !== 'S3') return NO_OPERATIONS;
  const { settings, distinctBasic } = read;
  // Two descriptions that name another bucket or role leave open where a record goes.
  if (!settings.BucketARN || !settings.RoleARN || distinctBasic.BucketARN || distinctBasic.RoleARN) {
    return NO_OPERATIONS;
  }
  const { DataFormatConversionConfiguration: conversion, DynamicPartitioningConfiguration: partitioning } = settings;
  const off = (configuration: { Enabled?: boolean | undefined } | undefined) =>
    configuration === undefined || configuration.Enabled === false;
  return off(conversion) && off(partitioning) ? throughProcessing(settings.ProcessingConfiguration) : NO_OPERATIONS;
}

/** Only a stream with direct input can turn encryption on or change its key. */
export function canStartEncryption(stream: StreamDescription): boolean {
  return stream.DeliveryStreamType === 'DirectPut';
}

/** By the reported status alone: a stopped stream still names its last key type. */
export function canStopEncryption(stream: StreamDescription): boolean {
  return stream.DeliveryStreamEncryptionConfiguration?.Status === 'ENABLED';
}

export interface StreamEncryptionReading {
  /** Encryption is off and the key returned with it is the last one the stream had, not one in use. */
  historicalKey: boolean;
  /** Encryption is being turned on or off, so neither may be asked for again yet. */
  changing: boolean;
}

/** What a description's encryption says beyond its members. Both are false when the description has none. */
export function readStreamEncryption(
  encryption: DeliveryStreamEncryptionConfiguration | undefined,
): StreamEncryptionReading {
  const { Status: status, KeyType: keyType, KeyARN: keyArn } = encryption ?? {};
  return {
    historicalKey: status === 'DISABLED' && (keyType !== undefined || keyArn !== undefined),
    changing: status === 'ENABLING' || status === 'DISABLING',
  };
}
