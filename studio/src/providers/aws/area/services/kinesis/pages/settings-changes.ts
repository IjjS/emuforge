import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { usePageFlash } from '../../../components/page-flash';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { useInvalidateStreamReads } from '../queries';
import { isMissingKinesisResource } from '../streams-api';

export interface StreamChangeRequest {
  endpoint: string | undefined;
  operation: string;
  canSave: boolean;
  save: (endpoint: string, signal: AbortSignal) => Promise<string | undefined>;
  onSaved: (message: string) => void;
  onFailure?: (failure: RequestFailure) => void;
  onDismiss: () => void;
}

export function useStreamChangeRequest({
  endpoint,
  operation,
  canSave,
  save,
  onSaved,
  onFailure,
  onDismiss,
}: StreamChangeRequest) {
  const pageSignal = usePageSignal();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const unavailable = !canSave || endpoint === undefined || pending || failure?.kind === 'not-implemented';

  async function submit() {
    if (unavailable || endpoint === undefined || inFlight.current) return;

    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    const signal = pageSignal();
    try {
      const message = await save(endpoint, signal);
      if (!signal.aborted && message !== undefined) onSaved(message);
    } catch (error) {
      if (!signal.aborted) {
        const refusal = failureOf(error, operation);
        setFailure(refusal);
        onFailure?.(refusal);
      }
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  function dismiss() {
    if (!inFlight.current) onDismiss();
  }

  return { pending, failure, unavailable, submit, dismiss };
}

export function useSettingsChanges(name: string, refresh: () => void) {
  const flash = usePageFlash();
  const invalidate = useInvalidateStreamReads();

  function refreshChanges() {
    invalidate(name);
    refresh();
  }

  return {
    onSaved: (message: string) => {
      flash.show([{ type: 'success', content: message }]);
      refreshChanges();
    },
    onPartialSave: (message: string) => {
      flash.show([{ type: 'warning', content: message, announcedInDialog: true }]);
      refreshChanges();
    },
    onFailure: (failure: RequestFailure) => {
      if (isMissingKinesisResource(failure)) refresh();
    },
  };
}
