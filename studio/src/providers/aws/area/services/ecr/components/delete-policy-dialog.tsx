import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import { reportedServiceCode } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem, CodeAndMessage } from '../../../components/failure-states';
import type { FlashItem } from '../../../components/page-flash';
import { failureOf } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { DELETE_LIFECYCLE_POLICY } from '../lifecycle-api';
import { DELETE_REPOSITORY_POLICY } from '../policy-api';
import { useDeleteLifecyclePolicy, useDeleteRepositoryPolicy } from '../policy-queries';

export type PolicyKind = 'repository' | 'lifecycle';

interface DeletePolicyDialogProps {
  endpoint: string;
  name: string;
  kind: PolicyKind;
  onDeleted: () => void;
  onDismiss: () => void;
  onUnavailable: (item: FlashItem) => void;
}

export function DeletePolicyDialog({
  endpoint,
  name,
  kind,
  onDeleted,
  onDismiss,
  onUnavailable,
}: DeletePolicyDialogProps) {
  const repositoryDelete = useDeleteRepositoryPolicy(endpoint, name);
  const lifecycleDelete = useDeleteLifecyclePolicy(endpoint, name);
  const mutation = kind === 'repository' ? repositoryDelete : lifecycleDelete;
  const operation = kind === 'repository' ? DELETE_REPOSITORY_POLICY : DELETE_LIFECYCLE_POLICY;
  const inFlight = useRef(false);
  const [typed, setTyped] = useState('');
  const [feedback, setFeedback] = useState<FlashItem>();
  const pending = mutation.isPending;
  const canConfirm = typed === 'delete' && !pending;

  function handleDismiss() {
    if (!inFlight.current) onDismiss();
  }

  function handleConfirm() {
    if (!canConfirm || inFlight.current) return;
    inFlight.current = true;
    setFeedback(undefined);
    mutation.mutate(undefined, {
      onSuccess: () => {
        inFlight.current = false;
        onDeleted();
      },
      onError: (error) => {
        inFlight.current = false;
        const failure = failureOf(error, operation);
        const item = actionFailureItem(failure, operation, endpoint);
        if (failure.kind === 'not-implemented') {
          onUnavailable(item);
          return;
        }
        const code = reportedServiceCode(failure);
        setFeedback(
          failure.kind !== 'access-denied' || code === undefined
            ? item
            : {
                ...item,
                content: (
                  <>
                    {operation} was refused: <CodeAndMessage code={code} message={failure.message} />
                  </>
                ),
              },
        );
      },
    });
  }

  return (
    <AreaModal
      visible
      header={
        <>
          Delete the {kind} policy of <ValueText kind="name" value={name} />?
        </>
      }
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!canConfirm} loading={pending} onClick={handleConfirm}>
              Delete
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box variant="p">
          The {kind} policy is removed from your local emulator.{' '}
          {kind === 'lifecycle' && 'The last preview stays until a new one runs. '}
          This cannot be undone.
        </Box>
        {feedback && (
          <DialogRefusal occurrence={feedback}>
            <Alert type={feedback.type} header={feedback.header}>
              {feedback.content}
            </Alert>
          </DialogRefusal>
        )}
        <FormField label="To confirm, type delete.">
          <Input
            value={typed}
            readOnly={pending}
            autoComplete={false}
            spellcheck={false}
            onChange={({ detail }) => setTyped(detail.value)}
            onKeyDown={({ detail }) => {
              if (detail.key === 'Enter' && !detail.isComposing) handleConfirm();
            }}
          />
        </FormField>
      </SpaceBetween>
    </AreaModal>
  );
}
