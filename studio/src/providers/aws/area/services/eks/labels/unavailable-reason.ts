import type { RequestFailure } from '../../../../../../lib/aws/request';

/** Why an action cannot be used any more: the emulator answered its operation with 501. */
export function unavailableReason(failure: RequestFailure | undefined): string | undefined {
  return failure?.kind === 'not-implemented' ? `${failure.operation} is not implemented by the emulator.` : undefined;
}
