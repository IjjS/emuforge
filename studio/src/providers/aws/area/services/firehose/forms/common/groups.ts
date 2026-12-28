import type {
  BufferingHints,
  CloudWatchLoggingOptions,
  RetryOptions,
  SecretsManagerConfiguration,
} from '@aws-sdk/client-firehose';

import {
  errorsOf,
  groupInput,
  numberError,
  numberInput,
  numberText,
  type FieldErrors,
  type NumberLimits,
} from './contract';
import { dependent, dependentError, scopeOf, type Dependent } from './dependent';

// The groups every destination family shares, apart from S3 (s3.ts) and the processors (processing.ts). The contract
// they follow is in contract.ts.

export interface BufferingLimits {
  size: NumberLimits;
  interval: NumberLimits;
}

function bufferingLimits(minSize: number, maxSize: number, maxInterval = 900, required = false): BufferingLimits {
  return {
    size: { min: minSize, max: maxSize, unit: 'MB', required },
    interval: { min: 0, max: maxInterval, unit: 'seconds' },
  };
}

/** What each destination takes, by the API's model. A partitioned S3 destination is refused below 64 MB, unset too. */
export const BUFFERING_LIMITS = {
  s3: bufferingLimits(1, 128),
  partitionedS3: bufferingLimits(64, 128, 900, true),
  search: bufferingLimits(1, 100),
  splunk: bufferingLimits(1, 5, 60),
  httpEndpoint: bufferingLimits(1, 64),
  snowflake: bufferingLimits(1, 128),
  iceberg: bufferingLimits(1, 128),
} as const satisfies Record<string, BufferingLimits>;

/** Both numbers, as every family names them. */
export type BufferingDraft = Record<keyof BufferingHints, string>;

export function bufferingDraft(held: BufferingHints | undefined): BufferingDraft {
  return { SizeInMBs: numberText(held?.SizeInMBs), IntervalInSeconds: numberText(held?.IntervalInSeconds) };
}

export function bufferingErrors(draft: BufferingDraft, start: BufferingDraft, limits: BufferingLimits): FieldErrors {
  return errorsOf({
    SizeInMBs: numberError(draft.SizeInMBs, start.SizeInMBs, limits.size),
    IntervalInSeconds: numberError(draft.IntervalInSeconds, start.IntervalInSeconds, limits.interval),
  });
}

export function bufferingInput(draft: BufferingDraft, held: BufferingHints | undefined): BufferingHints | undefined {
  return groupInput(held, {
    SizeInMBs: numberInput(draft.SizeInMBs),
    IntervalInSeconds: numberInput(draft.IntervalInSeconds),
  });
}

export const RETRY_LIMITS: NumberLimits = { min: 0, max: 7200, unit: 'seconds' };

export type RetryDraft = Record<keyof RetryOptions, string>;

export function retryDraft(held: RetryOptions | undefined): RetryDraft {
  return { DurationInSeconds: numberText(held?.DurationInSeconds) };
}

export function retryErrors(draft: RetryDraft, start: RetryDraft): FieldErrors {
  return errorsOf({ DurationInSeconds: numberError(draft.DurationInSeconds, start.DurationInSeconds, RETRY_LIMITS) });
}

export function retryInput(draft: RetryDraft, held: RetryOptions | undefined): RetryOptions | undefined {
  return groupInput(held, { DurationInSeconds: numberInput(draft.DurationInSeconds) });
}

export interface LoggingDraft {
  Enabled: boolean | undefined;
  LogGroupName: string | undefined;
  LogStreamName: Dependent;
}

/** The scope of a log stream. A blank group is none. */
export function logScope(group: string | undefined): string | undefined {
  return scopeOf(group === '' ? undefined : group);
}

export function loggingDraft(held: CloudWatchLoggingOptions | undefined): LoggingDraft {
  return {
    Enabled: held?.Enabled,
    LogGroupName: held?.LogGroupName,
    LogStreamName: dependent(held?.LogStreamName, logScope(held?.LogGroupName)),
  };
}

export function loggingErrors(draft: LoggingDraft): FieldErrors {
  return errorsOf({ LogStreamName: dependentError(draft.LogStreamName, 'a log stream', draft.LogGroupName) });
}

export function loggingInput(
  { Enabled, LogGroupName, LogStreamName }: LoggingDraft,
  held: CloudWatchLoggingOptions | undefined,
): CloudWatchLoggingOptions | undefined {
  return groupInput(held, { Enabled, LogGroupName, LogStreamName: LogStreamName.value });
}

export interface SecretsDraft {
  Enabled: boolean | undefined;
  SecretARN: string | undefined;
  RoleARN: string | undefined;
}

export function secretsDraft(held: SecretsManagerConfiguration | undefined): SecretsDraft {
  return { Enabled: held?.Enabled, SecretARN: held?.SecretARN, RoleARN: held?.RoleARN };
}

/** `required` for a form that cannot leave the group out. */
export function secretsErrors(draft: SecretsDraft, { required = false }: { required?: boolean } = {}): FieldErrors {
  const given = draft.SecretARN !== undefined || draft.RoleARN !== undefined;
  return errorsOf({
    Enabled: draft.Enabled === undefined && (required || given) ? 'Choose whether to use a secret.' : undefined,
    SecretARN: draft.Enabled === true && draft.SecretARN === undefined ? 'Choose a secret.' : undefined,
  });
}

export function secretsInput(
  draft: SecretsDraft,
  held: SecretsManagerConfiguration | undefined,
): SecretsManagerConfiguration | undefined {
  return groupInput(held, draft);
}
