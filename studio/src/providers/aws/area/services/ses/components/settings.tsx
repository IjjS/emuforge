import Alert from '@cloudscape-design/components/alert';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';

export function useSettingsWrite(
  endpoint: string | undefined,
  operation: string,
  context: string,
  onSuccess: () => void,
  onUnavailable: () => void,
) {
  const follow = useFollow();
  const pageSignal = usePageSignal();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const unavailable = failure?.kind === 'not-implemented';

  function showFailure(reason: RequestFailure) {
    setFailure({ ...reason });
    if (reason.kind === 'not-implemented') onUnavailable();
  }

  async function run(write: (endpoint: string, signal: AbortSignal) => Promise<unknown>) {
    if (inFlight.current || unavailable) return;
    if (endpoint === undefined) {
      showFailure({ kind: 'engine-did-not-answer', operation });
      return;
    }

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      await write(endpoint, signal);
    } catch (error) {
      if (!signal.aborted) showFailure(failureOf(error, operation));
      return;
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
    if (!signal.aborted) onSuccess();
  }

  const item = failure === undefined ? undefined : actionFailureItem(failure, context, endpoint);
  const feedback =
    item === undefined ? undefined : (
      <DialogRefusal occurrence={failure}>
        <Alert type={unavailable ? 'info' : 'error'} header={unavailable ? item.header : context}>
          <SpaceBetween size="xxs">
            {failure?.kind !== 'other' && !unavailable && item.header}
            {item.content}
            {(failure?.kind === 'engine-did-not-answer' || failure?.kind === 'emulator-did-not-answer') && (
              <Link href="/" onFollow={follow}>
                Connection status
              </Link>
            )}
          </SpaceBetween>
        </Alert>
      </DialogRefusal>
    );

  return { run, pending, inFlight, unavailable, feedback };
}
