import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { actionFailureItem } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { useDeleteUserPool } from '../pool-queries';
import { DELETE_USER_POOL } from '../pools-api';

// "Delete user pool {name}?" (issue 134, requirement "Delete"), from S1 and S3: confirmed by typing `delete`, it sends
// `DeleteUserPool` itself. A refusal (deletion protection, a pool gone) is shown in the dialog, which stays open with
// the word typed; a 501 is remembered by the opener, so the dialog opened again has its action disabled.

export const PROTECTED_SENTENCE =
  'Deletion protection is on. The emulator will refuse to delete this user pool until it is turned off.';

/** The pool a delete names: its id, and its name when read. */
export interface PoolToDelete {
  id: string;
  name?: string | undefined;
}

export interface DeleteUserPoolDialogProps {
  endpoint: string;
  pool: PoolToDelete;
  /** The opener read the pool and its deletion protection is on (S3); S1 does not know it. */
  protectionOn?: boolean;
  /** `DeleteUserPool` answered 501 before, in this page. */
  unavailable: boolean;
  onUnavailable: () => void;
  onDeleted: (pool: PoolToDelete) => void;
  onDismiss: () => void;
}

export function DeleteUserPoolDialog({
  endpoint,
  pool,
  protectionOn = false,
  unavailable,
  onUnavailable,
  onDeleted,
  onDismiss,
}: DeleteUserPoolDialogProps) {
  const remove = useDeleteUserPool(endpoint);
  const pageSignal = usePageSignal();
  const inFlight = useRef(false);
  const submitRef = useRef<ButtonProps.Ref>(null);
  const failureRef = useRef<AlertProps.Ref>(null);
  const [pending, setPending] = useState(false);
  const [typed, setTyped] = useState('');
  const [failure, setFailure] = useState<RequestFailure>();
  const shownFailure = unavailable ? ({ kind: 'not-implemented', operation: DELETE_USER_POOL } as const) : failure;
  const feedback = shownFailure && actionFailureItem(shownFailure, DELETE_USER_POOL, endpoint);
  const disabled = typed !== 'delete' || unavailable || shownFailure?.kind === 'not-implemented';
  const name = pool.name ?? pool.id;

  useEffect(() => {
    // Cloudscape moves focus to the heading when the dismiss button is hidden.
    if (pending) submitRef.current?.focus();
    if (failure) failureRef.current?.focus();
  }, [failure, pending]);

  const handleDismiss = () => {
    if (!inFlight.current) onDismiss();
  };

  const handleConfirm = async () => {
    if (disabled || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    const signal = pageSignal();
    try {
      await remove(pool.id, signal);
    } catch (error) {
      if (signal.aborted) return;
      const refusal = failureOf(error, DELETE_USER_POOL);
      setFailure(refusal);
      if (refusal.kind === 'not-implemented') onUnavailable();
      inFlight.current = false;
      setPending(false);
      return;
    }
    if (!signal.aborted) onDeleted(pool);
  };

  return (
    <AreaModal
      visible
      header={
        <>
          Delete user pool <NameText name={name} />?
        </>
      }
      closeAriaLabel="Close dialog"
      hideDismissButton={pending}
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button
              ref={submitRef}
              variant="primary"
              disabled={disabled}
              loading={pending}
              loadingText="Deleting user pool"
              onClick={() => void handleConfirm()}
            >
              Delete
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box variant="p">
          User pool ID <ValueText kind="name" value={pool.id} />
        </Box>
        <Box variant="p">
          The user pool, its users and its user pool clients are removed from your local emulator. This cannot be
          undone.
        </Box>
        {protectionOn && (
          <Alert type="warning" statusIconAriaLabel="Warning">
            {PROTECTED_SENTENCE}
          </Alert>
        )}
        {feedback && (
          <div role="alert">
            <Alert ref={failureRef} type={feedback.type} header={feedback.header}>
              {(shownFailure?.kind === 'emulator-did-not-answer' || shownFailure?.kind === 'engine-did-not-answer') &&
                `${DELETE_USER_POOL} failed. `}
              {feedback.content}
            </Alert>
          </div>
        )}
        <FormField label="To confirm, type delete.">
          <Input
            value={typed}
            placeholder="delete"
            disabled={pending}
            onChange={({ detail }) => setTyped(detail.value)}
            onKeyDown={({ detail }) => {
              if (detail.key === 'Enter') void handleConfirm();
            }}
          />
        </FormField>
      </SpaceBetween>
    </AreaModal>
  );
}
