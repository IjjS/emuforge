import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { FirehoseWrite } from '../queries';

/** Why nothing can be sent once a current description says that the stream does not exist. */
export const STREAM_MISSING = 'The delivery stream was not found.';

/** Why an action cannot be used any more on this visit: the emulator answered its operation with 501. */
export function unavailableReason(failure: RequestFailure | undefined): string | undefined {
  return failure?.kind === 'not-implemented' ? `${failure.operation} — Not implemented by the emulator` : undefined;
}

/** For a dialog that opens again: forget the last refusal, but not that the operation is not implemented. */
export function clearRefusal<Input, Result>({ failure, clear }: FirehoseWrite<Input, Result>): void {
  if (unavailableReason(failure) === undefined) clear();
}
