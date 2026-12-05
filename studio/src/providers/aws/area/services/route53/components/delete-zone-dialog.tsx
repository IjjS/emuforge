import Alert from '@cloudscape-design/components/alert';
import Button from '@cloudscape-design/components/button';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState, type ReactElement } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, readFailureState } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { useHostedZone, useInvalidateHostedZoneReads } from '../queries';
import { deleteHostedZone, OPERATIONS } from '../zones-api';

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
  const [deletedElsewhere, setDeletedElsewhere] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const gone = deletedElsewhere || read.value?.found === false;
  const extraRecords = read.value?.found === true ? (read.value.zone.recordCount ?? 2) - 2 : 0;
  const operation = OPERATIONS.deleteHostedZone;
  const readFailure =
    read.failure === undefined ? undefined : readFailureState(read.failure, connection, 'hosted zone');
  const item = failure === undefined ? undefined : actionFailureItem(failure, operation, endpoint);

  let unavailable: ReactElement | undefined;
  if (gone) {
    unavailable = <Alert type="info">This hosted zone is no longer in the emulator.</Alert>;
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
      <Alert type="warning">
        This hosted zone holds {extraRecords} {extraRecords === 1 ? 'record' : 'records'} besides its NS and SOA
        records. Delete them first.
      </Alert>
    );
  } else if (failure?.kind === 'not-implemented') {
    unavailable = (
      <Alert type="info" header={item?.header}>
        {item?.content}
      </Alert>
    );
  }

  async function handleConfirm() {
    if (unavailable !== undefined || endpoint === undefined || inFlight.current) return;

    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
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
          setDeletedElsewhere(true);
          break;
        case 'not-empty':
          read.refresh();
          break;
      }
    } catch (error) {
      if (!signal.aborted) setFailure(failureOf(error, operation));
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
          <NameText name={name} /> (<ValueText kind="name" value={id} />) is removed from your local emulator. This
          cannot be undone.
        </>
      }
      label="To confirm, type the hosted zone's name."
      name={name}
      action="Delete"
      pending={pending}
      unavailable={unavailable}
      feedback={
        item !== undefined && failure?.kind !== 'not-implemented' ? (
          <Alert type="error" header={item.header}>
            {item.content}
          </Alert>
        ) : undefined
      }
      onConfirm={() => void handleConfirm()}
      onDismiss={handleDismiss}
    />
  );
}
