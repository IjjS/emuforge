import type { RequestFailure } from '../../../../../../lib/aws/request';
import { OPERATIONS } from './client';

/** What a failed request means for the screen that sent it. */
export type FailureMeaning =
  /** The emulator holds no stream of this name. Only a description says so. */
  | 'missing-stream'
  /** The destination changed since the edit started: load it again. */
  | 'stale-version'
  /** Refused for the reason returned. */
  | 'refused'
  | 'access-denied'
  | 'not-implemented'
  | 'emulator-did-not-answer'
  | 'engine-did-not-answer';

export interface FailureReading {
  meaning: FailureMeaning;
  operation: string;
  /** What the emulator or the engine said, or its code when it said nothing more. */
  reason: string | undefined;
}

function isRefusal(failure: RequestFailure, operation: string, code: string): boolean {
  return failure.kind === 'other' && failure.operation === operation && failure.code === code;
}

/**
 * Whether the failure establishes that the stream does not exist. The puts answer the same code for a stream that is
 * only not active yet, so no other operation's refusal counts.
 */
export function isMissingStream(failure: RequestFailure): boolean {
  return isRefusal(failure, OPERATIONS.describeDeliveryStream, 'ResourceNotFoundException');
}

export function isStaleVersion(failure: RequestFailure): boolean {
  return isRefusal(failure, OPERATIONS.updateDestination, 'ConcurrentModificationException');
}

function meaningOf(failure: RequestFailure): FailureMeaning {
  if (failure.kind !== 'other') return failure.kind;
  if (isMissingStream(failure)) return 'missing-stream';
  return isStaleVersion(failure) ? 'stale-version' : 'refused';
}

export function readFirehoseFailure(failure: RequestFailure): FailureReading {
  const message = 'message' in failure && failure.message ? failure.message : undefined;
  return {
    meaning: meaningOf(failure),
    operation: failure.operation,
    reason: message ?? (failure.kind === 'other' ? failure.code : undefined),
  };
}
