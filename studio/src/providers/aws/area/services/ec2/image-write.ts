import { useRef, useState } from 'react';

import { actionFailureItem } from '../../components/failure-states';
import type { FlashItem } from '../../components/page-flash';
import { failureOf, noEndpoint, usePageSignal } from '../../components/use-token-listing';

export interface ImageWrite {
  pending: boolean;
  /** Why the last request failed; gone once another is sent. */
  failure: FlashItem | undefined;
  /** The emulator answered 501, so the request is not sent again. */
  unavailable: boolean;
  /** Sends one request at a time and hands its image ID to `done`, unless the page is gone by then. */
  send: (write: (endpoint: string, signal: AbortSignal) => Promise<string>, done: (id: string) => void) => void;
}

/** The one write of an image form: `operation` as the API names it, `label` as the form's button does. */
export function useImageWrite(endpoint: string | undefined, operation: string, label: string): ImageWrite {
  const pageSignal = usePageSignal();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<FlashItem>();
  const [unavailable, setUnavailable] = useState(false);

  const run: (...given: Parameters<ImageWrite['send']>) => Promise<void> = async (write, done) => {
    if (busy.current || unavailable) return;
    const signal = pageSignal();
    busy.current = true;
    setFailure(undefined);
    setPending(true);
    try {
      const id = await write(endpoint ?? noEndpoint(), signal);
      if (!signal.aborted) done(id);
    } catch (error) {
      if (signal.aborted) return;
      busy.current = false;
      setPending(false);
      const reason = failureOf(error, operation);
      setFailure(actionFailureItem(reason, label, endpoint));
      setUnavailable(reason.kind === 'not-implemented');
    }
  };

  return { pending, failure, unavailable, send: (write, done) => void run(write, done) };
}
