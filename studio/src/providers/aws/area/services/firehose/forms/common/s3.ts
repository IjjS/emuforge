import type {
  CompressionFormat,
  EncryptionConfiguration,
  S3DestinationConfiguration,
  S3DestinationDescription,
  S3DestinationUpdate,
} from '@aws-sdk/client-firehose';

import { changed, errorsOf, groupInput, textInput, under, type FieldErrors } from './contract';
import {
  BUFFERING_LIMITS,
  bufferingDraft,
  bufferingErrors,
  bufferingInput,
  loggingDraft,
  loggingErrors,
  loggingInput,
  type BufferingDraft,
  type BufferingLimits,
  type LoggingDraft,
} from './groups';
import type { EncryptionChoice } from './options';

/** `both` only for a stream that holds both settings; it is kept until the developer chooses one. */
export interface EncryptionDraft {
  choice: EncryptionChoice | 'both' | undefined;
  /** Kept while "No encryption" is chosen, so choosing the key again is no change. */
  key: string | undefined;
}

export function encryptionDraft(held: EncryptionConfiguration | undefined): EncryptionDraft {
  const none = held?.NoEncryptionConfig !== undefined;
  const kms = held?.KMSEncryptionConfig !== undefined;
  return {
    choice: none ? (kms ? 'both' : 'none') : kms ? 'kms' : undefined,
    key: held?.KMSEncryptionConfig?.AWSKMSKeyARN,
  };
}

export function encryptionErrors({ choice, key }: EncryptionDraft): FieldErrors {
  return errorsOf({ AWSKMSKeyARN: choice === 'kms' && key === undefined ? 'Choose a KMS key.' : undefined });
}

export function encryptionInput(
  { choice, key }: EncryptionDraft,
  held: EncryptionConfiguration | undefined,
): EncryptionConfiguration | undefined {
  const start = encryptionDraft(held);
  if (choice === start.choice && (choice === 'none' || key === start.key)) return held;
  if (choice === 'none') return { NoEncryptionConfig: 'NoEncryption' };
  return choice === undefined ? undefined : { KMSEncryptionConfig: { AWSKMSKeyARN: key } };
}

/** The settings every S3 location has: the primary one, a backup and another family's staging or failed records. */
export interface S3Draft {
  RoleARN: string | undefined;
  BucketARN: string | undefined;
  Prefix: string;
  ErrorOutputPrefix: string;
  BufferingHints: BufferingDraft;
  CompressionFormat: CompressionFormat | undefined;
  EncryptionConfiguration: EncryptionDraft;
  CloudWatchLoggingOptions: LoggingDraft;
}

/** What a stream returns for an S3 location. An Extended S3 description is one too; its other members are not read. */
export type HeldS3 = Partial<S3DestinationDescription>;

export function s3Draft(held: HeldS3 | undefined): S3Draft {
  return {
    RoleARN: held?.RoleARN,
    BucketARN: held?.BucketARN,
    Prefix: held?.Prefix ?? '',
    ErrorOutputPrefix: held?.ErrorOutputPrefix ?? '',
    BufferingHints: bufferingDraft(held?.BufferingHints),
    CompressionFormat: held?.CompressionFormat,
    EncryptionConfiguration: encryptionDraft(held?.EncryptionConfiguration),
    CloudWatchLoggingOptions: loggingDraft(held?.CloudWatchLoggingOptions),
  };
}

export const ERROR_PREFIX_GUIDANCE = 'Add an error output prefix when the prefix contains an expression.';

const MAX_PREFIX = 1024;
export const PREFIX_GUIDANCE = `Up to ${String(MAX_PREFIX)} characters.`;

function prefixError(text: string, start: string): string | undefined {
  return text !== start && text.length > MAX_PREFIX ? `Use up to ${String(MAX_PREFIX)} characters.` : undefined;
}

export function s3Errors(
  draft: S3Draft,
  start: S3Draft,
  { buffering = BUFFERING_LIMITS.s3 }: { buffering?: BufferingLimits } = {},
): FieldErrors {
  const prefixesChanged = draft.Prefix !== start.Prefix || draft.ErrorOutputPrefix !== start.ErrorOutputPrefix;
  const needsErrorPrefix = prefixesChanged && draft.Prefix.includes('!{') && draft.ErrorOutputPrefix === '';
  return {
    ...errorsOf({
      BucketARN: draft.BucketARN === undefined ? 'Choose a bucket.' : undefined,
      RoleARN: draft.RoleARN === undefined ? 'Choose a role.' : undefined,
      Prefix: prefixError(draft.Prefix, start.Prefix),
      ErrorOutputPrefix: needsErrorPrefix
        ? ERROR_PREFIX_GUIDANCE
        : prefixError(draft.ErrorOutputPrefix, start.ErrorOutputPrefix),
    }),
    ...under('BufferingHints', bufferingErrors(draft.BufferingHints, start.BufferingHints, buffering)),
    ...under('EncryptionConfiguration', encryptionErrors(draft.EncryptionConfiguration)),
    ...under('CloudWatchLoggingOptions', loggingErrors(draft.CloudWatchLoggingOptions)),
  };
}

function s3Members(draft: S3Draft, held: HeldS3 | undefined): S3DestinationUpdate {
  return {
    RoleARN: draft.RoleARN,
    BucketARN: draft.BucketARN,
    Prefix: textInput(draft.Prefix, held?.Prefix),
    ErrorOutputPrefix: textInput(draft.ErrorOutputPrefix, held?.ErrorOutputPrefix),
    BufferingHints: bufferingInput(draft.BufferingHints, held?.BufferingHints),
    CompressionFormat: draft.CompressionFormat,
    EncryptionConfiguration: encryptionInput(draft.EncryptionConfiguration, held?.EncryptionConfiguration),
    CloudWatchLoggingOptions: loggingInput(draft.CloudWatchLoggingOptions, held?.CloudWatchLoggingOptions),
  };
}

/** The whole location: for a create, and for an update that takes an S3 configuration in full (Iceberg). */
export function s3Configuration(draft: S3Draft, held?: HeldS3): S3DestinationConfiguration {
  const { RoleARN, BucketARN, ...others } = s3Members(draft, held);
  return { RoleARN, BucketARN, ...groupInput(undefined, others) };
}

/** The members that differ, or `undefined` when none does. Without a held location, as for a new backup, all set ones. */
export function s3Update(draft: S3Draft, held: HeldS3 | undefined): S3DestinationUpdate | undefined {
  const next = s3Members(draft, held);
  return groupInput<S3DestinationUpdate>(
    undefined,
    Object.fromEntries(
      Object.entries(next).map(([key, value]) => [
        key,
        changed<unknown>(value, held?.[key as keyof S3DestinationUpdate]),
      ]),
    ),
  );
}
