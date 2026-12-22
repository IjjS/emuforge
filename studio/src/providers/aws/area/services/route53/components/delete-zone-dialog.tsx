import Alert from '@cloudscape-design/components/alert';
import Button from '@cloudscape-design/components/button';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState, type ReactElement } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { DialogRefusal } from '../../../components/dialog-refusal';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, readFailureState } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { useHostedZone, useInvalidateHostedZoneReads } from '../queries';
import { deleteHostedZone, OPERATIONS } from '../zones-api';

type DeleteRefusal = { kind: 'not-found' | 'not-empty' } | { kind: 'failure'; failure: RequestFailure };

interface DeleteZoneDialogProps {
  id: string;
  name: string;
  connection: AreaConnection;
  onDeleted: (name: string) => void;
  onGone: () => void;
  onDismiss: () => void;
}

export function DeleteZoneDialog({ id, name, connection, onDeleted, onGone, onDismiss }: DeleteZoneDialogProps) {
  const endpoint = connection.engineOrigin;
  const read = useHostedZone(endpoint, id);
  const pageSignal = usePageSignal();
  const invalidate = useInvalidateHostedZoneReads();
  const follow = useFollow();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<DeleteRefusal>();
  const failure = refusal?.kind === 'failure' ? refusal.failure : undefined;
  const gone = refusal?.kind === 'not-found' || read.value?.found === false;
  const extraRecords = read.value?.found === true ? (read.value.zone.recordCount ?? 2) - 2 : 0;
  const operation = OPERATIONS.deleteHostedZone;
  const readFailure =
    read.failure === undefined ? undefined : readFailureState(read.failure, connection, 'hosted zone');
  const item = failure === undefined ? undefined : actionFailureItem(failure, operation, endpoint);

  let unavailable: ReactElement | undefined;
  if (gone) {
    unavailable = (
      <DialogRefusal occurrence={refusal?.kind === 'not-found' ? refusal : undefined}>
        <Alert type="info">This hosted zone is no longer in the emulator.</Alert>
      </DialogRefusal>
    );
  } else if (readFailure !== undefined) {
    unavailable = (
      <SpaceBetween size="xs">
        <Alert type={readFailure.type === 'info' ? 'info' : 'error'} header={readFailure.first}>
          {readFailure.detail}
        </Alert>
        {readFailure.recovery && (
          <Link href="/" onFollow={follow}>
            Connection status
          </Link>
        )}
        <Button onClick={read.refresh}>Try again</Button>
      </SpaceBetween>
    );
  } else if (read.value === undefined) {
    unavailable = <StatusIndicator type="loading">Loading hosted zone</StatusIndicator>;
  } else if (extraRecords > 0) {
    unavailable = (
      <DialogRefusal occurrence={refusal?.kind === 'not-empty' ? refusal : undefined}>
        <Alert type="warning">
          This hosted zone holds {extraRecords} {extraRecords === 1 ? 'record' : 'records'} besides its NS and SOA
          records. Delete them first.
        </Alert>
      </DialogRefusal>
    );
  } else if (failure?.kind === 'not-implemented') {
    unavailable = (
      <DialogRefusal occurrence={refusal}>
        <Alert type="info" header={item?.header}>
          {item?.content}
        </Alert>
      </DialogRefusal>
    );
  }

  async function handleConfirm() {
    if (unavailable !== undefined || endpoint === undefined || inFlight.current) return;

    inFlight.current = true;
    setPending(true);
    setRefusal(undefined);
    const signal = pageSignal();
    try {
      const result = await deleteHostedZone(endpoint, id, signal);
      if (signal.aborted) return;
      switch (result.kind) {
        case 'deleted':
          invalidate(id);
          onDeleted(name);
          break;
        case 'not-found':
          setRefusal({ kind: result.kind });
          break;
        case 'not-empty':
          setRefusal({ kind: result.kind });
          read.refresh();
          break;
      }
    } catch (error) {
      if (!signal.aborted) setRefusal({ kind: 'failure', failure: failureOf(error, operation) });
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  function handleDismiss() {
    if (inFlight.current) return;
    if (gone) {
      invalidate(id);
      onGone();
    } else {
      onDismiss();
    }
  }

  return (
    <ConfirmNameDialog
      visible
      header="Delete hosted zone?"
      body={
        <>
          <ValueText kind="name" value={name} /> (<ValueText kind="name" value={id} />) is removed from your local
          emulator. This cannot be undone.
        </>
      }
      label="To confirm, type the hosted zone's name."
      name={name}
      action="Delete"
      pending={pending}
      unavailable={unavailable}
      feedback={
        item !== undefined && failure?.kind !== 'not-implemented' ? (
          <DialogRefusal occurrence={refusal}>
            <Alert type="error" header={item.header}>
              {item.content}
            </Alert>
          </DialogRefusal>
        ) : undefined
      }
      onConfirm={() => void handleConfirm()}
      onDismiss={handleDismiss}
    />
  );
}
