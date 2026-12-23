import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { usePageFlash } from '../../../components/page-flash';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { useInvalidateStreamReads } from '../queries';
import { streamPropertyReasons, type StreamProperty } from '../settings-state';
import { isMissingKinesisResource, type StreamDetails } from '../streams-api';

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
  const [refusal, setRefusal] = useState<{ failure: RequestFailure }>();
  const failure = refusal?.failure;
  const unavailable = !canSave || endpoint === undefined || pending || failure?.kind === 'not-implemented';

  async function submit() {
    if (unavailable || endpoint === undefined || inFlight.current) return;

    inFlight.current = true;
    setPending(true);
    setRefusal(undefined);
    const signal = pageSignal();
    try {
      const message = await save(endpoint, signal);
      if (!signal.aborted && message !== undefined) onSaved(message);
    } catch (error) {
      if (!signal.aborted) {
        const failure = failureOf(error, operation);
        setRefusal({ failure });
        onFailure?.(failure);
      }
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  function dismiss() {
    if (!inFlight.current) onDismiss();
  }

  return { pending, failure, refusal, unavailable, submit, dismiss };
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

type StreamPropertyDialog =
  | { kind: 'retention'; name: string; hours: number }
  | { kind: 'shards'; name: string; open: number }
  | { kind: 'mode'; name: string; arn: string; mode: 'ON_DEMAND' | 'PROVISIONED' | null };

export function useStreamPropertyEdits(stream: StreamDetails | undefined) {
  const [dialog, setDialog] = useState<StreamPropertyDialog>();
  const reasons = streamPropertyReasons(stream);

  function open(kind: StreamProperty) {
    if (stream === undefined || reasons[kind] !== undefined) return;
    const { name, retentionHours, openShardCount, arn, mode } = stream;
    switch (kind) {
      case 'retention':
        if (retentionHours !== undefined) setDialog({ kind, name, hours: retentionHours });
        break;
      case 'shards':
        if (openShardCount !== undefined) setDialog({ kind, name, open: openShardCount });
        break;
      case 'mode':
        if (arn !== undefined) {
          setDialog({ kind, name, arn, mode: mode === 'ON_DEMAND' || mode === 'PROVISIONED' ? mode : null });
        }
        break;
    }
  }

  return { dialog, reasons, open, dismiss: () => setDialog(undefined) };
}
