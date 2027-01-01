import type { RequestFailure } from '../../../../../../lib/aws/request';

/** Why an action is unavailable once the emulator said that it does not implement its operation. */
export function unavailableReason(failure: RequestFailure | undefined): string | undefined {
  return failure?.kind === 'not-implemented' ? `${failure.operation}: Not implemented by the emulator` : undefined;
}
