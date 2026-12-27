import type {
  DynamicPartitioningConfiguration,
  ExtendedS3DestinationConfiguration,
  ExtendedS3DestinationDescription,
  ExtendedS3DestinationUpdate,
  S3BackupMode,
} from '@aws-sdk/client-firehose';

import { changed, errorsOf, groupInput, textInput, under, type FieldErrors } from '../common/contract';
import {
  BUFFERING_LIMITS,
  retryDraft,
  retryErrors,
  retryInput,
  type BufferingLimits,
  type RetryDraft,
} from '../common/groups';
import type { FixedOption } from '../common/options';
import { processingDraft, processingErrors, processingInput, type ProcessingDraft } from '../common/processing';
import { s3Configuration, s3Draft, s3Errors, s3Update, type S3Draft } from '../common/s3';
import {
  CONVERSION_GUIDANCE,
  conversionDraft,
  conversionErrors,
  conversionInput,
  converts,
  type ConversionDraft,
} from './conversion';

// The primary S3 destination, always as Extended S3: the emulator returns and updates a basic one as the same
// destination. The contract the form follows is in ../common/contract.ts. A create sends `extendedS3Configuration`, an
// edit `extendedS3Update`: the emulator merges this destination by member, `undefined` when nothing differs.

/** What a stream returns for its S3 destination. The basic description fits too where a stream returns no other. */
export type HeldExtendedS3 = Partial<ExtendedS3DestinationDescription>;

export interface PartitioningDraft {
  Enabled: boolean | undefined;
  RetryOptions: RetryDraft;
}

export interface ExtendedS3Draft extends S3Draft {
  FileExtension: string;
  CustomTimeZone: string;
  DynamicPartitioningConfiguration: PartitioningDraft;
  ProcessingConfiguration: ProcessingDraft;
  DataFormatConversionConfiguration: ConversionDraft;
  S3BackupMode: S3BackupMode | undefined;
  /** What was entered stays while backup is off, and is neither checked nor sent. */
  S3BackupConfiguration: S3Draft;
}

export function extendedS3Draft(held: HeldExtendedS3 | undefined): ExtendedS3Draft {
  const partitioning = held?.DynamicPartitioningConfiguration;
  return {
    ...s3Draft(held),
    FileExtension: held?.FileExtension ?? '',
    CustomTimeZone: held?.CustomTimeZone ?? '',
    DynamicPartitioningConfiguration: {
      Enabled: partitioning?.Enabled,
      RetryOptions: retryDraft(partitioning?.RetryOptions),
    },
    ProcessingConfiguration: processingDraft(held?.ProcessingConfiguration),
    DataFormatConversionConfiguration: conversionDraft(held?.DataFormatConversionConfiguration),
    S3BackupMode: held?.S3BackupMode,
    S3BackupConfiguration: s3Draft(held?.S3BackupDescription),
  };
}

/** Whether the form opened on a stream that exists: every S3 destination names its bucket. */
export function isEdit(start: ExtendedS3Draft): boolean {
  return start.BucketARN !== undefined;
}

export function isPartitioned({ DynamicPartitioningConfiguration }: ExtendedS3Draft): boolean {
  return DynamicPartitioningConfiguration.Enabled === true;
}

export function backsUp({ S3BackupMode }: ExtendedS3Draft): boolean {
  return S3BackupMode === 'Enabled';
}

/** The buffer of the destination: a partitioned one is refused below 64 MB. */
export function extendedS3Buffering(draft: ExtendedS3Draft): BufferingLimits {
  return isPartitioned(draft) ? BUFFERING_LIMITS.partitionedS3 : BUFFERING_LIMITS.s3;
}

export const BACKUP_MODES: readonly FixedOption<S3BackupMode>[] = [
  { value: 'Disabled', label: 'Disabled', description: 'Sends S3 backup as disabled.' },
  { value: 'Enabled', label: 'Enabled', description: 'Sends S3 backup as enabled, with the location entered below.' },
];

const MAX_EXTENSION = 128;
const EXTENSION_START = 'Start a file extension with a period.';
const EXTENSION_CHARACTERS = "Use lowercase letters, digits and ! - _ . * ' ( ) after the period.";
export const EXTENSION_GUIDANCE = `${EXTENSION_START} Up to ${String(MAX_EXTENSION)} characters. ${EXTENSION_CHARACTERS}`;

function extensionError(text: string, start: string): string | undefined {
  if (text === start || text === '') return undefined;
  if (!text.startsWith('.')) return EXTENSION_START;
  if (text.length > MAX_EXTENSION) return `Use up to ${String(MAX_EXTENSION)} characters.`;
  return /^\.[0-9a-z!\-_.*'()]+$/.test(text) ? undefined : EXTENSION_CHARACTERS;
}

const MAX_TIME_ZONE = 50;
const TIME_ZONE_CHARACTERS = 'Use letters, slashes and underscores, as in Asia/Seoul.';
export const TIME_ZONE_GUIDANCE = `Up to ${String(MAX_TIME_ZONE)} characters. ${TIME_ZONE_CHARACTERS}`;

function timeZoneError(text: string, start: string): string | undefined {
  if (text === start || text === '') return undefined;
  if (text.length > MAX_TIME_ZONE) return `Use up to ${String(MAX_TIME_ZONE)} characters.`;
  return /^[a-zA-Z/_]+$/.test(text) ? undefined : TIME_ZONE_CHARACTERS;
}

/** Conversion and a compressed S3 output exclude each other. A stream that holds both is judged once one changes. */
function compressionError(draft: ExtendedS3Draft, start: ExtendedS3Draft): string | undefined {
  const compresses = ({ CompressionFormat, DataFormatConversionConfiguration }: ExtendedS3Draft) =>
    converts(DataFormatConversionConfiguration) &&
    CompressionFormat !== undefined &&
    CompressionFormat !== 'UNCOMPRESSED';
  if (!compresses(draft) || (compresses(start) && draft.CompressionFormat === start.CompressionFormat)) {
    return undefined;
  }
  return CONVERSION_GUIDANCE;
}

export function extendedS3Errors(draft: ExtendedS3Draft, start: ExtendedS3Draft): FieldErrors {
  return {
    ...s3Errors(draft, start, { buffering: extendedS3Buffering(draft) }),
    ...errorsOf({
      CompressionFormat: compressionError(draft, start),
      FileExtension: extensionError(draft.FileExtension, start.FileExtension),
      CustomTimeZone: timeZoneError(draft.CustomTimeZone, start.CustomTimeZone),
    }),
    ...(isPartitioned(draft) &&
      under(
        'DynamicPartitioningConfiguration.RetryOptions',
        retryErrors(
          draft.DynamicPartitioningConfiguration.RetryOptions,
          start.DynamicPartitioningConfiguration.RetryOptions,
        ),
      )),
    ...under('ProcessingConfiguration', processingErrors(draft.ProcessingConfiguration)),
    ...under(
      'DataFormatConversionConfiguration',
      conversionErrors(draft.DataFormatConversionConfiguration, start.DataFormatConversionConfiguration),
    ),
    ...(backsUp(draft) &&
      under('S3BackupConfiguration', s3Errors(draft.S3BackupConfiguration, start.S3BackupConfiguration))),
  };
}

/** The switch goes with a changed retry duration: the emulator takes the group as a whole. */
function partitioningInput(
  { Enabled, RetryOptions }: PartitioningDraft,
  held: DynamicPartitioningConfiguration | undefined,
): DynamicPartitioningConfiguration | undefined {
  if (Enabled !== true) return groupInput(held, { Enabled });
  return groupInput(held, { Enabled, RetryOptions: retryInput(RetryOptions, held?.RetryOptions) });
}

/** The members Extended S3 has beside the basic ones, each as a whole. */
function extendedMembers(draft: ExtendedS3Draft, held: HeldExtendedS3 | undefined) {
  return {
    ProcessingConfiguration: processingInput(draft.ProcessingConfiguration, held?.ProcessingConfiguration),
    FileExtension: textInput(draft.FileExtension, held?.FileExtension),
    CustomTimeZone: textInput(draft.CustomTimeZone, held?.CustomTimeZone),
    DynamicPartitioningConfiguration: partitioningInput(
      draft.DynamicPartitioningConfiguration,
      held?.DynamicPartitioningConfiguration,
    ),
    DataFormatConversionConfiguration: conversionInput(
      draft.DataFormatConversionConfiguration,
      held?.DataFormatConversionConfiguration,
    ),
    S3BackupMode: draft.S3BackupMode,
  } satisfies ExtendedS3DestinationUpdate;
}

export function extendedS3Configuration(draft: ExtendedS3Draft): ExtendedS3DestinationConfiguration {
  return {
    ...s3Configuration(draft),
    ...groupInput<Partial<ExtendedS3DestinationConfiguration>>(undefined, {
      ...extendedMembers(draft, undefined),
      S3BackupConfiguration: backsUp(draft) ? s3Configuration(draft.S3BackupConfiguration) : undefined,
    }),
  };
}

/** The backup's part of an edit. Turning it on needs its whole location, one the stream already holds included. */
function backupUpdate(draft: ExtendedS3Draft, held: HeldExtendedS3 | undefined) {
  if (!backsUp(draft)) return undefined;
  const { S3BackupConfiguration: backup } = draft;
  return held?.S3BackupMode === 'Enabled'
    ? s3Update(backup, held.S3BackupDescription)
    : s3Configuration(backup, held?.S3BackupDescription);
}

export function extendedS3Update(
  draft: ExtendedS3Draft,
  held: HeldExtendedS3 | undefined,
): ExtendedS3DestinationUpdate | undefined {
  const members = Object.entries(extendedMembers(draft, held)).map(([key, value]) => [
    key,
    changed<unknown>(value, held?.[key as keyof HeldExtendedS3]),
  ]);
  return groupInput<ExtendedS3DestinationUpdate>(undefined, {
    ...s3Update(draft, held),
    ...(Object.fromEntries(members) as ExtendedS3DestinationUpdate),
    S3BackupUpdate: backupUpdate(draft, held),
  });
}
