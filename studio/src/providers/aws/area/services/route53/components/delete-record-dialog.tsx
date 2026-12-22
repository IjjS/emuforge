import Alert from '@cloudscape-design/components/alert';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { DialogRefusal } from '../../../components/dialog-refusal';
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
  const [refusal, setRefusal] = useState<{ failure: RequestFailure }>();
  const failure = refusal?.failure;
  const unavailable = failure?.kind === 'not-implemented';
  const item = failure && actionFailureItem(failure, CHANGE_RECORDS, endpoint);
  const feedback = item && (
    <DialogRefusal occurrence={refusal}>
      <Alert type={item.type} header={item.header}>
        {item.content}
      </Alert>
    </DialogRefusal>
  );

  async function handleConfirm() {
    if (inFlight.current || unavailable) return;
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setRefusal(undefined);
    try {
      const result = await changeRecord(endpoint, zoneId, 'DELETE', row.set, signal);
      if (signal.aborted) return;
      if (result.kind === 'changed') onChanged(row.name, row.type);
      else setRefusal({ failure: result.failure });
    } catch (error) {
      if (!signal.aborted) setRefusal({ failure: failureOf(error, CHANGE_RECORDS) });
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  return (
    <ConfirmNameDialog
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
        </>
      }
      name="delete"
      label="To confirm, type “delete” in the field."
      action="Delete"
      pending={pending}
      unavailable={unavailable ? feedback : undefined}
      feedback={unavailable ? undefined : feedback}
      onConfirm={() => void handleConfirm()}
      onDismiss={() => {
        if (!inFlight.current) onDismiss();
      }}
    />
  );
}
