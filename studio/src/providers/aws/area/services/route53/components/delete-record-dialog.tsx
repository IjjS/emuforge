import Box from '@cloudscape-design/components/box';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ConfirmDialog } from '../../../components/confirm-dialog';
import { actionFailureItem } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { CHANGE_RECORDS, changeRecord } from '../record-changes-api';
import type { RecordRow } from '../records-api';

interface DeleteRecordDialogProps {
  endpoint: string;
  zoneId: string;
  row: RecordRow;
  onChanged: (name: string, type: RecordRow['type']) => void;
  onDismiss: () => void;
}

export function DeleteRecordDialog({ endpoint, zoneId, row, onChanged, onDismiss }: DeleteRecordDialogProps) {
  const pageSignal = usePageSignal();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const feedback = failure && actionFailureItem(failure, CHANGE_RECORDS, endpoint);

  async function handleConfirm() {
    if (inFlight.current || failure?.kind === 'not-implemented') return;
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      const result = await changeRecord(endpoint, zoneId, 'DELETE', row.set, signal);
      if (signal.aborted) return;
      if (result.kind === 'changed') onChanged(row.name, row.type);
      else setFailure(result.failure);
    } catch (error) {
      if (!signal.aborted) setFailure(failureOf(error, CHANGE_RECORDS));
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  return (
    <ConfirmDialog
      visible
      header="Delete record?"
      body={
        <>
          <NameText name={row.name} /> {row.type}
          {row.set.SetIdentifier !== undefined && (
            <>
              {' ('}
              <NameText name={row.set.SetIdentifier} />
              {')'}
            </>
          )}{' '}
          is removed from this hosted zone in your local emulator. This cannot be undone.
          {feedback && (
            <Box variant="span" display="block" margin={{ top: 's' }}>
              <span role="alert">
                <StatusIndicator type={feedback.type === 'info' ? 'info' : 'error'}>{feedback.header}</StatusIndicator>
                {feedback.content !== undefined && <> {feedback.content}</>}
              </span>
            </Box>
          )}
        </>
      }
      word="delete"
      action="Delete"
      pending={pending}
      onConfirm={() => void handleConfirm()}
      onDismiss={() => {
        if (!inFlight.current) onDismiss();
      }}
    />
  );
}
