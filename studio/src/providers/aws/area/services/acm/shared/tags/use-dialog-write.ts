import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../../lib/aws/request';
import { failureOf, usePageSignal } from '../../../../components/use-token-listing';

/** One dialog's write, as `WriteDialog` shows it. */
export interface DialogWrite {
  operation: string;
  pending: boolean;
  /** The last refusal, a new object for each. */
  failure: RequestFailure | undefined;
  /** The emulator answered this operation with 501, here or before the dialog opened. */
  unsupported: boolean;
}

interface DialogWriteOptions {
  operation: string;
  endpoint: string | undefined;
  unsupported: boolean;
  onUnsupported: (operation: string) => void;
  /** A success leaves the dialog open for another write. Otherwise it closes, and nothing more is sent until then. */
  staysOpen?: boolean;
}

/**
 * A dialog's write, one at a time. It ends with the dialog, so an answer that comes later changes nothing. A failure
 * stays in the dialog with what was entered.
 */
export function useDialogWrite({
  operation,
  endpoint,
  unsupported,
  onUnsupported,
  staysOpen = false,
}: DialogWriteOptions) {
  const dialogSignal = usePageSignal();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();

  async function run<T>(
    send: (endpoint: string, signal: AbortSignal) => Promise<T>,
    onSuccess: (answer: T) => void,
  ): Promise<void> {
    if (inFlight.current || unsupported) return;
    if (endpoint === undefined) {
      setFailure({ kind: 'engine-did-not-answer', operation });
      return;
    }
    const signal = dialogSignal();
    const unlock = () => {
      inFlight.current = false;
      setPending(false);
    };
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      const answer = await send(endpoint, signal);
      if (signal.aborted) return;
      if (staysOpen) unlock();
      onSuccess(answer);
    } catch (error) {
      if (signal.aborted) return;
      unlock();
      const refused = failureOf(error, operation);
      setFailure(refused);
      if (refused.kind === 'not-implemented') onUnsupported(operation);
    }
  }

  const write: DialogWrite = { operation, pending, failure, unsupported };
  return { write, run };
}
