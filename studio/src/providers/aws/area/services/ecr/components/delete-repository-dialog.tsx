import Alert from '@cloudscape-design/components/alert';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem } from '../../../components/failure-states';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { DELETE_REPOSITORY, deleteRepository } from '../repositories-api';

interface DeleteRepositoryDialogProps {
  endpoint: string;
  name: string;
  onDeleted: (name: string) => void;
  onDismiss: () => void;
  onUnavailable?: () => void;
}

export function DeleteRepositoryDialog({
  endpoint,
  name,
  onDeleted,
  onDismiss,
  onUnavailable,
}: DeleteRepositoryDialogProps) {
  const pageSignal = usePageSignal();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<{ failure: RequestFailure }>();
  const failure = refusal?.failure;
  const unavailable = failure?.kind === 'not-implemented';
  const item = failure && actionFailureItem(failure, DELETE_REPOSITORY, endpoint);
  const feedback = item && (
    <DialogRefusal occurrence={refusal}>
      <Alert type={item.type} header={item.header}>
        {(failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer') &&
          `${DELETE_REPOSITORY} failed. `}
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
      await deleteRepository(endpoint, name, signal);
    } catch (error) {
      if (signal.aborted) return;
      const refusal = failureOf(error, DELETE_REPOSITORY);
      setRefusal({ failure: refusal });
      if (refusal.kind === 'not-implemented') onUnavailable?.();
      return;
    } finally {
      if (!signal.aborted) {
        inFlight.current = false;
        setPending(false);
      }
    }
    if (!signal.aborted) onDeleted(name);
  }

  return (
    <ConfirmNameDialog
      visible
      header={
        <>
          Delete repository <ValueText kind="name" value={name} />?
        </>
      }
      body="The repository and every image it holds are removed from your local emulator. This cannot be undone."
      label="To confirm, type the repository's name."
      name={name}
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
