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
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { useDeleteUser } from '../user-queries';
import { ADMIN_DELETE_USER } from '../users-api';

// "Delete user {username}?" (issue 134, requirement "Delete"), from S5 and S7: confirmed by typing `delete`, it sends
// `AdminDeleteUser` itself. A refusal (a user gone) is shown in the dialog, which stays open with the word typed; a
// 501 is remembered by the opener, so the dialog opened again has its action disabled.

export interface DeleteUserDialogProps {
  endpoint: string;
  poolId: string;
  /** The user's `Username` as listed or read: what the call names the user by. */
  username: string;
  /** The user's email, when the pool holds one: what tells users apart when the username is a UUID. */
  email?: string | undefined;
  /** `AdminDeleteUser` answered 501 before, in this page. */
  unavailable: boolean;
  onUnavailable: () => void;
  onDeleted: (username: string) => void;
  onDismiss: () => void;
}

export function DeleteUserDialog({
  endpoint,
  poolId,
  username,
  email,
  unavailable,
  onUnavailable,
  onDeleted,
  onDismiss,
}: DeleteUserDialogProps) {
  const remove = useDeleteUser(endpoint);
  const pageSignal = usePageSignal();
  const inFlight = useRef(false);
  const submitRef = useRef<ButtonProps.Ref>(null);
  const failureRef = useRef<AlertProps.Ref>(null);
  const [pending, setPending] = useState(false);
  const [typed, setTyped] = useState('');
  const [failure, setFailure] = useState<RequestFailure>();
  const shownFailure = unavailable ? ({ kind: 'not-implemented', operation: ADMIN_DELETE_USER } as const) : failure;
  const feedback = shownFailure && actionFailureItem(shownFailure, ADMIN_DELETE_USER, endpoint);
  const disabled = typed !== 'delete' || unavailable || shownFailure?.kind === 'not-implemented';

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
      await remove(poolId, username, signal);
    } catch (error) {
      if (signal.aborted) return;
      const refusal = failureOf(error, ADMIN_DELETE_USER);
      setFailure(refusal);
      if (refusal.kind === 'not-implemented') onUnavailable();
      inFlight.current = false;
      setPending(false);
      return;
    }
    if (!signal.aborted) onDeleted(username);
  };

  return (
    <AreaModal
      visible
      header={
        <>
          Delete user <ValueText kind="name" value={username} />?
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
              loadingText="Deleting user"
              onClick={() => void handleConfirm()}
            >
              Delete
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {email !== undefined && email !== '' && (
          <Box variant="p">
            Email <ValueText kind="name" value={email} />
          </Box>
        )}
        <Box variant="p">The user is removed from your local emulator. This cannot be undone.</Box>
        {feedback && (
          <div role="alert">
            <Alert ref={failureRef} type={feedback.type} header={feedback.header}>
              {(shownFailure?.kind === 'emulator-did-not-answer' || shownFailure?.kind === 'engine-did-not-answer') &&
                `${ADMIN_DELETE_USER} failed. `}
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
