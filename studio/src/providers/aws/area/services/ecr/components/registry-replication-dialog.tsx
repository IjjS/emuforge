import type { PutReplicationConfigurationCommandInput, ReplicationRule } from '@aws-sdk/client-ecr';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useMemo, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import type { AreaConnection } from '../../../components/emulator-line';
import { PUT_REPLICATION } from '../registry-replication-api';
import {
  replicationDraft,
  replicationInput,
  validReplicationRules,
  type ReplicationRuleRow,
} from '../registry-replication-form';
import { ReplicationReadFeedback, ReplicationWriteFailure } from './registry-replication-feedback';
import { ReplicationFields } from './registry-replication-fields';

interface ReplicationDialogProps {
  connection: AreaConnection;
  ready: boolean;
  rules: ReplicationRule[] | undefined;
  readFailure: RequestFailure | undefined;
  writeRefusal: { failure: RequestFailure } | undefined;
  pending: boolean;
  onRetry: () => void;
  onDismiss: () => void;
  onSave: (input: PutReplicationConfigurationCommandInput) => void;
}

export function ReplicationDialog({
  connection,
  ready,
  rules,
  readFailure,
  writeRefusal,
  pending,
  onRetry,
  onDismiss,
  onSave,
}: ReplicationDialogProps) {
  const start = useMemo(() => replicationDraft(rules ?? []), [rules]);
  const [draft, setDraft] = useState<ReplicationRuleRow[]>();
  const [confirming, setConfirming] = useState(false);
  const [word, setWord] = useState('');
  const nextRow = useRef(0);
  const confirmation = useRef<InputProps.Ref>(null);
  const value = draft ?? start;
  const input = replicationInput(value);
  const changed = JSON.stringify(replicationInput(start)) !== JSON.stringify(input);
  const valid = validReplicationRules(value);
  const unavailable = writeRefusal?.failure.kind === 'not-implemented';
  const unavailableReason = unavailable ? `${PUT_REPLICATION} is not implemented by the emulator.` : undefined;
  const canSave = ready && changed && valid && !unavailable;

  useEffect(() => {
    if (confirming) confirmation.current?.focus();
  }, [confirming]);

  function handleSave() {
    if (!canSave || pending) return;
    if (start.length > 0 && value.length === 0) {
      setConfirming(true);
      return;
    }
    onSave(input);
  }

  function handleDismiss() {
    if (pending) return;
    if (confirming) {
      setConfirming(false);
      setWord('');
      return;
    }
    onDismiss();
  }

  function handleClear() {
    if (word === 'clear' && canSave && !pending) onSave(input);
  }

  return (
    <AreaModal
      visible
      size="large"
      header={confirming ? 'Clear all replication rules?' : 'Edit replication'}
      closeAriaLabel="Close"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              {confirming ? 'Keep editing' : 'Cancel'}
            </Button>
            {confirming ? (
              <Button
                variant="primary"
                disabled={word !== 'clear' || !canSave}
                disabledReason={unavailableReason}
                loading={pending}
                loadingText="Clearing replication rules"
                onClick={handleClear}
              >
                Clear rules
              </Button>
            ) : (
              <Button
                variant="primary"
                disabled={!canSave}
                disabledReason={unavailableReason}
                loading={pending}
                loadingText="Saving changes"
                onClick={handleSave}
              >
                Save changes
              </Button>
            )}
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {!ready ? (
          <ReplicationReadFeedback connection={connection} failure={readFailure} onRetry={onRetry} />
        ) : confirming ? (
          <>
            <Box variant="p">This removes every saved replication rule.</Box>
            <FormField label="To confirm, type “clear” in the field.">
              <Input
                ref={confirmation}
                value={word}
                disabled={pending}
                onChange={({ detail }) => setWord(detail.value)}
                onKeyDown={({ detail }) => {
                  if (detail.key === 'Enter') handleClear();
                }}
              />
            </FormField>
          </>
        ) : (
          <ReplicationFields
            connection={connection}
            draft={value}
            start={start}
            disabled={pending}
            nextKey={() => `new-${nextRow.current++}`}
            onChange={setDraft}
          />
        )}
        {writeRefusal && <ReplicationWriteFailure connection={connection} refusal={writeRefusal} />}
      </SpaceBetween>
    </AreaModal>
  );
}
