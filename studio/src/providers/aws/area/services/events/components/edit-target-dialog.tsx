import type { Target } from '@aws-sdk/client-eventbridge';
import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem } from '../../../components/failure-states';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { PUT_TARGETS, saveTarget } from '../target-api';
import { targetDraftDiffers, targetDraftFrom, validateTargetEdit, type TargetField } from '../target-form';
import { TargetFields, type TargetFieldsRef } from './target-fields';

interface EditTargetDialogProps {
  connection: AreaConnection & { engineOrigin: string };
  bus: string;
  rule: string;
  target: Target;
  operationUnavailable?: boolean;
  onSaved: (id: string) => void;
  onUnavailable: () => void;
  onDismiss: () => void;
}

export function EditTargetDialog({
  connection,
  bus,
  rule,
  target,
  operationUnavailable,
  onSaved,
  onUnavailable,
  onDismiss,
}: EditTargetDialogProps) {
  const endpoint = connection.engineOrigin;
  const fields = useRef<TargetFieldsRef>(null);
  const pageSignal = usePageSignal();
  const inFlight = useRef(false);
  const [read] = useState(target);
  const [start] = useState(() => targetDraftFrom(read));
  const [draft, setDraft] = useState(start);
  const [pending, setPending] = useState(false);
  const [validated, setValidated] = useState(false);
  const [gone, setGone] = useState<{ kind: 'gone' }>();
  const [submission, setFailure] = useState<{ failure: RequestFailure }>();
  const localFailure = submission?.failure;
  const failure =
    localFailure ?? (operationUnavailable ? { kind: 'not-implemented', operation: PUT_TARGETS } : undefined);
  const unavailable =
    operationUnavailable || (failure?.kind === 'not-implemented' && failure.operation === PUT_TARGETS);
  const errors = validated ? validateTargetEdit(draft, read) : {};
  const item = failure && actionFailureItem(failure, failure.operation, endpoint);

  async function handleSave() {
    if (inFlight.current || unavailable) return;
    setValidated(true);
    setFailure(undefined);
    setGone(undefined);
    const [first] = Object.keys(validateTargetEdit(draft, read)) as TargetField[];
    if (first !== undefined) {
      fields.current?.focus(first);
      return;
    }
    if (!targetDraftDiffers(start, draft)) {
      onDismiss();
      return;
    }

    inFlight.current = true;
    setPending(true);
    const signal = pageSignal();
    try {
      const result = await saveTarget(endpoint, bus, rule, draft, signal);
      if (signal.aborted) return;
      if (result.kind === 'gone') setGone({ ...result });
      else onSaved(draft.id);
    } catch (error) {
      if (signal.aborted) return;
      const refusal = failureOf(error, PUT_TARGETS);
      setFailure({ failure: refusal });
      if (refusal.operation === PUT_TARGETS && refusal.kind === 'not-implemented') onUnavailable();
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  function handleDismiss() {
    if (!inFlight.current) onDismiss();
  }

  return (
    <AreaModal
      visible
      header={`Edit target ${start.id}`}
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={unavailable}
              loading={pending}
              loadingText="Saving target"
              onClick={() => void handleSave()}
            >
              Save
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <TargetFields
          mode="edit"
          target={read}
          ref={fields}
          connection={connection}
          draft={draft}
          errors={errors}
          disabled={pending}
          onChange={setDraft}
        />
        {gone && (
          <DialogRefusal occurrence={gone}>
            <Alert type="error">
              Target {start.id} is no longer on {rule}. Saving would add it again, so nothing was saved.
            </Alert>
          </DialogRefusal>
        )}
        {item && (
          <DialogRefusal occurrence={submission}>
            <Alert type={item.type} header={item.header}>
              {(failure?.kind === 'engine-did-not-answer' || failure?.kind === 'emulator-did-not-answer') &&
                `${failure.operation} failed. `}
              {item.content}
            </Alert>
          </DialogRefusal>
        )}
      </SpaceBetween>
    </AreaModal>
  );
}
