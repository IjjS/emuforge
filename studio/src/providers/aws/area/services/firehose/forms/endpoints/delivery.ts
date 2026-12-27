import type {
  BufferingHints,
  CloudWatchLoggingOptions,
  ProcessingConfiguration,
  RetryOptions,
  S3DestinationConfiguration,
  S3DestinationDescription,
  S3DestinationUpdate,
  SecretsManagerConfiguration,
} from '@aws-sdk/client-firehose';

import { changed, groupInput, under, type FieldErrors } from '../common/contract';
import {
  bufferingDraft,
  bufferingErrors,
  bufferingInput,
  loggingDraft,
  loggingErrors,
  loggingInput,
  retryDraft,
  retryErrors,
  retryInput,
  secretsDraft,
  secretsErrors,
  secretsInput,
  type BufferingDraft,
  type BufferingLimits,
  type LoggingDraft,
  type RetryDraft,
  type SecretsDraft,
} from '../common/groups';
import type { FixedOption } from '../common/options';
import { processingDraft, processingErrors, processingInput, type ProcessingDraft } from '../common/processing';
import { s3Configuration, s3Draft, s3Errors, s3Update, type S3Draft } from '../common/s3';

// What an HTTP endpoint, a Splunk and a Snowflake destination have in common: how records are buffered, processed,
// retried and logged, the secret, and the S3 location beside the destination.

/** The two backup modes of a family. */
export interface BackupModes<Mode extends string> {
  options: readonly FixedOption<Mode>[];
  /** The mode the emulator refuses to leave once the stream holds it. */
  permanent?: Mode;
}

export function backupModes<Failed extends string, All extends string>(
  failed: Failed,
  all: All,
  { permanent }: { permanent: boolean },
): BackupModes<Failed | All> {
  return {
    options: [
      { value: failed, label: failed, description: 'Asks for only the records that failed to be kept in S3.' },
      { value: all, label: all, description: 'Asks for every record to be kept in S3.' },
    ],
    ...(permanent && { permanent: all }),
  };
}

interface DeliveryMembers<Mode extends string> {
  BufferingHints?: BufferingHints | undefined;
  ProcessingConfiguration?: ProcessingConfiguration | undefined;
  RetryOptions?: RetryOptions | undefined;
  SecretsManagerConfiguration?: SecretsManagerConfiguration | undefined;
  CloudWatchLoggingOptions?: CloudWatchLoggingOptions | undefined;
  S3BackupMode?: Mode | undefined;
}

export interface HeldDelivery<Mode extends string> extends DeliveryMembers<Mode> {
  S3DestinationDescription?: S3DestinationDescription | undefined;
}

export interface DeliveryDraft<Mode extends string> {
  S3BackupMode: Mode | undefined;
  S3Configuration: S3Draft;
  BufferingHints: BufferingDraft;
  RetryOptions: RetryDraft;
  ProcessingConfiguration: ProcessingDraft;
  SecretsManagerConfiguration: SecretsDraft;
  CloudWatchLoggingOptions: LoggingDraft;
}

export function deliveryDraft<Mode extends string>(held: HeldDelivery<Mode> | undefined): DeliveryDraft<Mode> {
  return {
    S3BackupMode: held?.S3BackupMode,
    S3Configuration: s3Draft(held?.S3DestinationDescription),
    BufferingHints: bufferingDraft(held?.BufferingHints),
    RetryOptions: retryDraft(held?.RetryOptions),
    ProcessingConfiguration: processingDraft(held?.ProcessingConfiguration),
    SecretsManagerConfiguration: secretsDraft(held?.SecretsManagerConfiguration),
    CloudWatchLoggingOptions: loggingDraft(held?.CloudWatchLoggingOptions),
  };
}

export function deliveryErrors<Mode extends string>(
  draft: DeliveryDraft<Mode>,
  start: DeliveryDraft<Mode>,
  buffering: BufferingLimits,
): FieldErrors {
  return {
    ...under('SecretsManagerConfiguration', secretsErrors(draft.SecretsManagerConfiguration)),
    ...under('S3Configuration', s3Errors(draft.S3Configuration, start.S3Configuration)),
    ...under('BufferingHints', bufferingErrors(draft.BufferingHints, start.BufferingHints, buffering)),
    ...under('RetryOptions', retryErrors(draft.RetryOptions, start.RetryOptions)),
    ...under('ProcessingConfiguration', processingErrors(draft.ProcessingConfiguration)),
    ...under('CloudWatchLoggingOptions', loggingErrors(draft.CloudWatchLoggingOptions)),
  };
}

function deliveryMembers<Mode extends string>(
  draft: DeliveryDraft<Mode>,
  held: HeldDelivery<Mode> | undefined,
): DeliveryMembers<Mode> {
  return {
    BufferingHints: bufferingInput(draft.BufferingHints, held?.BufferingHints),
    ProcessingConfiguration: processingInput(draft.ProcessingConfiguration, held?.ProcessingConfiguration),
    RetryOptions: retryInput(draft.RetryOptions, held?.RetryOptions),
    SecretsManagerConfiguration: secretsInput(draft.SecretsManagerConfiguration, held?.SecretsManagerConfiguration),
    CloudWatchLoggingOptions: loggingInput(draft.CloudWatchLoggingOptions, held?.CloudWatchLoggingOptions),
    S3BackupMode: draft.S3BackupMode,
  };
}

/** The members of `next` that are set. */
export function membersSet<T extends object>(next: T): Partial<T> {
  return groupInput<Partial<T>>(undefined, next) ?? {};
}

/** The members of `next` that differ from the stream's. */
export function membersChanged<T extends object>(next: T, held: { [Key in keyof T]?: unknown }): Partial<T> {
  return membersSet(
    Object.fromEntries(
      Object.entries(next).map(([key, value]) => [key, changed<unknown>(value, held[key as keyof T])]),
    ) as Partial<T>,
  );
}

export function deliveryConfiguration<Mode extends string>(
  draft: DeliveryDraft<Mode>,
): DeliveryMembers<Mode> & { S3Configuration: S3DestinationConfiguration } {
  return { ...membersSet(deliveryMembers(draft, undefined)), S3Configuration: s3Configuration(draft.S3Configuration) };
}

/** The groups that differ, each whole, and of the S3 location only the members that differ. */
export function deliveryUpdate<Mode extends string>(
  draft: DeliveryDraft<Mode>,
  held: HeldDelivery<Mode>,
): DeliveryMembers<Mode> & { S3Update?: S3DestinationUpdate } {
  const S3Update = s3Update(draft.S3Configuration, held.S3DestinationDescription);
  return { ...membersChanged(deliveryMembers(draft, held), held), ...(S3Update !== undefined && { S3Update }) };
}

/** An update, or `undefined` when nothing differs. */
export function updateOf<T extends object>(members: T): T | undefined {
  return Object.keys(members).length === 0 ? undefined : members;
}
