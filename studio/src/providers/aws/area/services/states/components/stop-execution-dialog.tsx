import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea from '@cloudscape-design/components/textarea';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { EXECUTION_OPERATIONS } from '../execution-api';
import { useStopExecution } from '../queries';

// "Stop execution {name}?" on S6 (issue 86, requirement, "Stopping an execution"; design task 5): the optional error
// and cause, within the emulator's limits of 256 and 32768 characters. "Stop" sends `StopExecution` with what was
// entered; a refusal stays in the dialog with the operation and the emulator's reason, what was entered kept; a 501
// disables "Stop", and the page keeps it so for the next opening (`unavailable`).

/** The emulator's limits of the error and the cause, in characters. */
export const ERROR_LIMIT = 256;
export const CAUSE_LIMIT = 32768;

const BODY = 'The execution ends as Aborted. The error and cause are kept with it.';

interface StopExecutionDialogProps {
  endpoint: string;
  /** The execution's ARN, as the emulator gave it. */
  arn: string;
  /** The execution's name. */
  name: string;
  /** `StopExecution` answered 501 on an earlier attempt. */
  unavailable: boolean;
  onUnavailable: () => void;
  onStopped: () => void;
  /** A stop is in flight (`true`), or it was refused (`false`); an answer that stopped it goes to `onStopped`. */
  onPendingChange: (pending: boolean) => void;
  onDismiss: () => void;
}

function tooLong(value: string, limit: number): string | undefined {
  return value.length > limit ? `Enter at most ${limit.toLocaleString('en-US')} characters.` : undefined;
}

export function StopExecutionDialog({
  endpoint,
  arn,
  name,
  unavailable,
  onUnavailable,
  onStopped,
  onPendingChange,
  onDismiss,
}: StopExecutionDialogProps) {
  const pageSignal = usePageSignal();
  const stop = useStopExecution(endpoint);
  const busy = useRef(false);
  const [error, setError] = useState('');
  const [cause, setCause] = useState('');
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();

  const errorText = tooLong(error, ERROR_LIMIT);
  const causeText = tooLong(cause, CAUSE_LIMIT);
  // A 501 on this opening disables "Stop" at once, as one on an earlier opening does (`unavailable`).
  const down = unavailable || failure?.kind === 'not-implemented';
  const shown: RequestFailure | undefined = down
    ? { kind: 'not-implemented', operation: EXECUTION_OPERATIONS.stopExecution }
    : failure;
  const item = shown === undefined ? undefined : actionFailureItem(shown, EXECUTION_OPERATIONS.stopExecution, endpoint);
  // A failure the engine reports without naming its operation gets the operation's name in front of its text.
  const namesNoOperation = shown?.kind === 'emulator-did-not-answer' || shown?.kind === 'engine-did-not-answer';

  async function handleStop() {
    if (busy.current || down || errorText !== undefined || causeText !== undefined) return;
    const signal = pageSignal();
    busy.current = true;
    setPending(true);
    onPendingChange(true);
    setFailure(undefined);
    try {
      await stop(arn, { ...(error === '' ? {} : { error }), ...(cause === '' ? {} : { cause }) }, signal);
    } catch (reason) {
      if (signal.aborted) return;
      const refusal = failureOf(reason, EXECUTION_OPERATIONS.stopExecution);
      setFailure({ ...refusal });
      if (refusal.kind === 'not-implemented') onUnavailable();
      busy.current = false;
      setPending(false);
      onPendingChange(false);
      return;
    }
    if (!signal.aborted) onStopped();
  }

  function handleDismiss() {
    if (!busy.current) onDismiss();
  }

  return (
    <AreaModal
      visible
      header={
        <>
          Stop execution <NameText name={name} />?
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
            <Button variant="primary" loading={pending} disabled={down} onClick={() => void handleStop()}>
              Stop
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box variant="p">{BODY}</Box>
        {item !== undefined && shown !== undefined && (
          <DialogRefusal occurrence={failure}>
            <Alert type={item.type} header={item.header}>
              {namesNoOperation && `${EXECUTION_OPERATIONS.stopExecution} failed. `}
              {item.content}
            </Alert>
          </DialogRefusal>
        )}
        <FormField
          label="Error"
          description="Optional."
          constraintText={`Up to ${ERROR_LIMIT.toLocaleString('en-US')} characters.`}
          errorText={errorText}
        >
          <Input
            value={error}
            readOnly={pending}
            invalid={errorText !== undefined}
            autoComplete={false}
            spellcheck={false}
            onChange={({ detail }) => {
              setError(detail.value);
            }}
          />
        </FormField>
        <FormField
          label="Cause"
          description="Optional."
          constraintText={`Up to ${CAUSE_LIMIT.toLocaleString('en-US')} characters.`}
          errorText={causeText}
        >
          <Textarea
            value={cause}
            rows={4}
            readOnly={pending}
            invalid={causeText !== undefined}
            spellcheck={false}
            onChange={({ detail }) => {
              setCause(detail.value);
            }}
          />
        </FormField>
      </SpaceBetween>
    </AreaModal>
  );
}
