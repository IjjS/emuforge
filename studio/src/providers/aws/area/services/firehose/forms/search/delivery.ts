import type {
  CloudWatchLoggingOptions,
  ProcessingConfiguration,
  RetryOptions,
  S3DestinationDescription,
} from '@aws-sdk/client-firehose';

import { changed, under, type FieldErrors } from '../common/contract';
import {
  loggingDraft,
  loggingErrors,
  loggingInput,
  retryDraft,
  retryErrors,
  retryInput,
  type LoggingDraft,
  type RetryDraft,
} from '../common/groups';
import { processingDraft, processingErrors, processingInput, type ProcessingDraft } from '../common/processing';
import { s3Draft, s3Errors, type S3Draft } from '../common/s3';

// What Redshift (redshift.ts) and the three search families (search.ts) have alike. Each of the two files gives a
// family as the contract of ../common/contract.ts asks: `<family>Draft(held)`, `<family>Errors(draft, start)`,
// `<family>Configuration(draft)` for a create and `<family>Update(draft, held)` for an edit, which is `undefined` when
// nothing differs. `held` is the family's own description as the stream returned it. An error's path names the member
// of the create's configuration, on an edit too.

export interface DeliveryDraft {
  RoleARN: string | undefined;
  /** The staging location of Redshift, and where a search destination keeps documents. */
  S3Configuration: S3Draft;
  ProcessingConfiguration: ProcessingDraft;
  RetryOptions: RetryDraft;
  CloudWatchLoggingOptions: LoggingDraft;
}

export interface HeldDelivery {
  RoleARN?: string | undefined;
  S3DestinationDescription?: S3DestinationDescription | undefined;
  ProcessingConfiguration?: ProcessingConfiguration | undefined;
  RetryOptions?: RetryOptions | undefined;
  CloudWatchLoggingOptions?: CloudWatchLoggingOptions | undefined;
}

export function deliveryDraft(held: HeldDelivery | undefined): DeliveryDraft {
  return {
    RoleARN: held?.RoleARN,
    S3Configuration: s3Draft(held?.S3DestinationDescription),
    ProcessingConfiguration: processingDraft(held?.ProcessingConfiguration),
    RetryOptions: retryDraft(held?.RetryOptions),
    CloudWatchLoggingOptions: loggingDraft(held?.CloudWatchLoggingOptions),
  };
}

export function roleError(role: string | undefined): string | undefined {
  return role === undefined ? 'Choose a role.' : undefined;
}

export function locationErrors(draft: DeliveryDraft, start: DeliveryDraft): FieldErrors {
  return under('S3Configuration', s3Errors(draft.S3Configuration, start.S3Configuration));
}

export function deliveryOptionErrors(draft: DeliveryDraft, start: DeliveryDraft): FieldErrors {
  return {
    ...under('ProcessingConfiguration', processingErrors(draft.ProcessingConfiguration)),
    ...under('RetryOptions', retryErrors(draft.RetryOptions, start.RetryOptions)),
    ...under('CloudWatchLoggingOptions', loggingErrors(draft.CloudWatchLoggingOptions)),
  };
}

/** The members a create and an update name alike, each whole. The S3 location is not one of them. */
export function deliveryMembers(draft: DeliveryDraft, held: HeldDelivery | undefined) {
  return {
    RoleARN: draft.RoleARN,
    ProcessingConfiguration: processingInput(draft.ProcessingConfiguration, held?.ProcessingConfiguration),
    RetryOptions: retryInput(draft.RetryOptions, held?.RetryOptions),
    CloudWatchLoggingOptions: loggingInput(draft.CloudWatchLoggingOptions, held?.CloudWatchLoggingOptions),
  };
}

/** The members that are not as the stream holds them. */
export function differing<Members extends object>(
  next: Members,
  held: { [Key in keyof Members]?: Members[Key] | undefined },
): Partial<Members> {
  return Object.fromEntries(
    Object.entries(next).map(([key, value]) => [key, changed<unknown>(value, held[key as keyof Members])]),
  ) as Partial<Members>;
}

export interface TextLimits {
  max: number;
  /** What to say where a text is needed. A held text of such a member cannot be cleared: the API takes no blank one. */
  missing?: string;
  /** The text is needed on a create too. */
  required?: boolean;
}

export function textGuidance({ max, missing }: TextLimits): string {
  return missing === undefined ? `Up to ${String(max)} characters.` : `1–${String(max)} characters.`;
}

export function textError(text: string, start: string, { max, missing, required }: TextLimits): string | undefined {
  if (text === '') return required === true || start !== '' ? missing : undefined;
  return text !== start && text.length > max ? `Use up to ${String(max)} characters.` : undefined;
}
