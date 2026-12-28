import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AthenaWrite } from '../queries';

/** Why an action can no longer be used on this visit: the emulator does not implement its operation. */
export function unavailableReason(failure: RequestFailure | undefined): string | undefined {
  return failure?.kind === 'not-implemented' ? `${failure.operation} is not implemented by the emulator.` : undefined;
}

/** For a dialog that opens again: forget the last refusal, but not that the operation is not implemented. */
export function clearRefusal<Input, Result>({ failure, clear }: AthenaWrite<Input, Result>): void {
  if (unavailableReason(failure) === undefined) clear();
}
