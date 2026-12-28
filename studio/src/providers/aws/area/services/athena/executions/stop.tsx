import Alert from '@cloudscape-design/components/alert';
import Button from '@cloudscape-design/components/button';
import CopyToClipboard from '@cloudscape-design/components/copy-to-clipboard';
import { useEffect, useEffectEvent, useState, type ReactNode } from 'react';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { CodeAndMessage } from '../../../components/failure-states';
import { ValueText } from '../../../components/value-text';
import { useAthenaPage } from '../shared/visit';
import { useStopQueryExecution } from './reads';
import { canStopQueryExecution } from './requests';

const NOT_ANSWERED = 'The request may have been accepted. Close this dialog and refresh to see the current state.';

function refusalWords(failure: RequestFailure): { title: string; detail: ReactNode } {
  const title = 'Stop query execution failed.';
  switch (failure.kind) {
    case 'not-implemented':
      return { title: 'Not implemented by the emulator', detail: `${failure.operation} is not available.` };
    case 'access-denied':
      return { title, detail: `Access denied. ${failure.operation} was refused: ${failure.message}` };
    case 'emulator-did-not-answer':
      return { title, detail: `The emulator did not answer. ${failure.message} Check the emulator. ${NOT_ANSWERED}` };
    case 'engine-did-not-answer':
      return { title, detail: `The EmuForge engine did not answer. Start it. ${NOT_ANSWERED}` };
    case 'other':
      return { title, detail: <CodeAndMessage code={failure.code} message={refusalMessage(failure)} /> };
  }
}

function StopRefusal({ failure }: { failure: RequestFailure }) {
  const { title, detail } = refusalWords(failure);
  return (
    <DialogRefusal occurrence={failure}>
      <Alert type={failure.kind === 'not-implemented' ? 'info' : 'error'} header={title}>
        {detail}
      </Alert>
    </DialogRefusal>
  );
}

interface StopExecutionProps {
  id: string;
  state: string | undefined;
  /** Take the focus: "Stop" can go with the next state, and the focus the dialog gave back to it as well. */
  onAccepted: () => void;
}

/**
 * Stops an execution that has not ended, by its typed ID. Keep it mounted for the whole visit, while the execution is
 * read again or cannot be read too, so an open dialog and what it says stay.
 */
export function StopExecution({ id, state, onAccepted }: StopExecutionProps) {
  const { visit } = useAthenaPage();
  const [open, setOpen] = useState(false);
  const stop = useStopQueryExecution();
  const { failure } = stop;
  const unavailable = failure?.kind === 'not-implemented';
  const refusal = failure && <StopRefusal failure={failure} />;

  const [accepted, setAccepted] = useState(0);
  const giveFocus = useEffectEvent(onAccepted);
  useEffect(() => {
    if (accepted > 0) giveFocus();
  }, [accepted]);

  const handleConfirm = () =>
    stop.submit(id, () => {
      setOpen(false);
      setAccepted((count) => count + 1);
      visit.show([{ type: 'success', content: `Stop requested for ${id}.` }]);
    });

  return (
    <>
      {canStopQueryExecution(state) && (
        <Button
          disabled={unavailable}
          {...(unavailable && { disabledReason: `${failure.operation}: Not implemented by the emulator` })}
          onClick={() => {
            stop.clear();
            setOpen(true);
          }}
        >
          Stop
        </Button>
      )}
      <ConfirmNameDialog
        visible={open}
        header="Stop query execution"
        body={
          <>
            Stop query execution <ValueText kind="name" value={id} /> in the local emulator? It can still finish before
            the request takes effect.
          </>
        }
        label={`Type ${id} to confirm.`}
        name={id}
        nameCopy={
          <CopyToClipboard
            variant="button"
            textToCopy={id}
            copyButtonText="Copy ID"
            copySuccessText="ID copied"
            copyErrorText="ID could not be copied"
            popoverRenderWithPortal={false}
          />
        }
        action="Stop query execution"
        pending={stop.pending}
        pendingText="Requesting stop"
        unavailable={unavailable ? refusal : undefined}
        feedback={unavailable ? undefined : refusal}
        onConfirm={handleConfirm}
        onDismiss={() => setOpen(false)}
      />
    </>
  );
}
