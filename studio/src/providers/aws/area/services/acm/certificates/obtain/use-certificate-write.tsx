import { useRef, useState } from 'react';

import { refusalMessage, type RequestFailure } from '../../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../../components/emulator-line';
import { actionFailureItem, CodeAndMessage } from '../../../../components/failure-states';
import { usePageFlash, type FlashItem } from '../../../../components/page-flash';
import { failureOf, usePageSignal } from '../../../../components/use-token-listing';

const RECOVERY: Partial<Record<RequestFailure['kind'], string>> = {
  'engine-did-not-answer': 'Reconnect to the engine and retry.',
  'emulator-did-not-answer': 'Start the local emulator and retry.',
};

function failureItem(failure: RequestFailure, title: string, engineOrigin: string | undefined): FlashItem {
  const item = actionFailureItem(failure, failure.operation, engineOrigin);
  if (failure.kind === 'not-implemented') return item;
  const recovery = RECOVERY[failure.kind];
  return {
    type: 'error',
    header: title,
    content: (
      <>
        {failure.kind === 'other' ? (
          <div>
            {failure.operation} failed. <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />
          </div>
        ) : (
          <div>
            {item.header}. {item.content}
          </div>
        )}
        {recovery !== undefined && (
          <div>
            {failure.operation} failed. {recovery}
          </div>
        )}
      </>
    ),
  };
}

interface CertificateWriteOptions {
  operation: string;
  /** The heading of a failure, as in "Could not import certificate." */
  failedTitle: string;
  connection: AreaConnection;
}

/**
 * One page's write, one at a time. A success leaves the page through `onSuccess`, so the write stays locked from
 * then on; a failure is shown in the area's flash and unlocks the page with what was entered.
 */
export function useCertificateWrite({ operation, failedTitle, connection }: CertificateWriteOptions) {
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const [pending, setPending] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const locked = useRef(false);
  const retireFailure = useRef<() => void>(undefined);

  /** Resolves to whether this write failed; a call while another write runs does nothing. */
  async function run(
    send: (endpoint: string, signal: AbortSignal) => Promise<string>,
    onSuccess: (arn: string) => void,
  ): Promise<boolean> {
    if (locked.current || unsupported) return false;
    const signal = pageSignal();
    locked.current = true;
    setPending(true);
    retireFailure.current?.();
    try {
      const endpoint = connection.engineOrigin;
      const arn = endpoint === undefined ? undefined : await send(endpoint, signal);
      if (signal.aborted) return false;
      if (arn !== undefined) {
        onSuccess(arn);
        return false;
      }
      handleFailure({ kind: 'engine-did-not-answer', operation });
    } catch (error) {
      if (!signal.aborted) handleFailure(failureOf(error, operation));
    }
    return true;
  }

  function handleFailure(failure: RequestFailure) {
    locked.current = false;
    setPending(false);
    if (failure.kind === 'not-implemented') setUnsupported(true);
    flash.show([failureItem(failure, failedTitle, connection.engineOrigin)], (retire) => {
      retireFailure.current = retire;
    });
  }

  return { pending, unsupported, run };
}
