import type { RequestFailure } from '../../../../../lib/aws/request';

// A read the emulator answers 501 is not sent again from its page: each control that would send it stays where it is,
// unavailable, and says why. Every other failure keeps its controls.

/** Why the read that ended in `failure` cannot be sent again; `undefined` when it can. */
export function unsupportedReason(failure: RequestFailure | undefined): string | undefined {
  return failure?.kind === 'not-implemented' ? `The emulator does not implement ${failure.operation}.` : undefined;
}

/** What makes a Cloudscape button that sends the read that ended in `failure` unavailable; nothing when it can be sent. */
export function unsupportedControl(
  failure: RequestFailure | undefined,
): { disabled: true; disabledReason: string } | Record<string, never> {
  const disabledReason = unsupportedReason(failure);
  return disabledReason === undefined ? {} : { disabled: true, disabledReason };
}
