import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { CodeAndMessage } from '../../../components/failure-states';
import { ValueText } from '../../../components/value-text';
import type { AthenaWrite } from '../queries';
import { useAthenaPage } from '../shared/visit';
import { canStopQueryExecution } from './requests';

type Stop = AthenaWrite<string, void>;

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

/** Why an open confirmation no longer counts: the execution ended meanwhile, or its state is not known now. */
function NothingToStop({ state }: { state: string | undefined }) {
  return (
    <DialogRefusal occurrence={state ?? 'unknown'}>
      {state === undefined ? (
        <Alert type="warning" header="The current state is not known.">
          Close this dialog and refresh the query execution before you stop it.
        </Alert>
      ) : (
        <Alert type="info" header="This query execution can no longer be stopped.">
          Its state is now {state}.
        </Alert>
      )}
    </DialogRefusal>
  );
}

interface StopButtonProps {
  stop: Stop;
  onOpen: () => void;
  /** Take the focus, which would go with the button once the execution ends. */
  onFocusLost: () => void;
}

/** Render it only while the execution can be stopped. */
export function StopButton({ stop: { failure }, onOpen, onFocusLost }: StopButtonProps) {
  const place = useRef<HTMLSpanElement>(null);
  const giveFocus = useEffectEvent(onFocusLost);
  useLayoutEffect(() => {
    const element = place.current;
    // It runs before the button leaves the document, while the button still has the focus.
    return () => {
      if (element?.contains(document.activeElement)) giveFocus();
    };
  }, []);
  const unavailable = failure?.kind === 'not-implemented';
  return (
    <span ref={place}>
      <Button
        disabled={unavailable}
        {...(unavailable && { disabledReason: `${failure.operation}: Not implemented by the emulator` })}
        onClick={onOpen}
      >
        Stop
      </Button>
    </span>
  );
}

interface StopDialogProps {
  id: string;
  /** The state as last read, or `undefined` while it is not known. */
  state: string | undefined;
  stop: Stop;
  open: boolean;
  onClose: () => void;
  onAccepted: () => void;
  /** Take the focus when the button that opened the dialog may be gone. */
  onFocusLost: () => void;
}

/**
 * Confirms a stop of the execution shown. Keep it mounted for the whole visit, while the execution is read again or
 * cannot be read too, so an open dialog and what it says stay. The confirmation counts only while the execution can
 * still be stopped.
 */
export function StopDialog({ id, state, stop, open, onClose, onAccepted, onFocusLost }: StopDialogProps) {
  const { visit } = useAthenaPage();
  const { failure, pending } = stop;
  const stoppable = canStopQueryExecution(state);

  // Counted, so the focus moves after the dialog is gone and has given it back.
  const [astray, setAstray] = useState(0);
  const giveFocus = useEffectEvent(onFocusLost);
  useEffect(() => {
    if (astray > 0) giveFocus();
  }, [astray]);

  const handleDismiss = () => {
    if (pending) return;
    onClose();
    if (!stoppable) setAstray((count) => count + 1);
  };
  const handleConfirm = () => {
    if (!stoppable || pending) return;
    stop.submit(id, () => {
      onClose();
      setAstray((count) => count + 1);
      visit.show([{ type: 'success', content: `Stop requested for ${id}.` }]);
      onAccepted();
    });
  };

  return (
    <AreaModal
      visible={open}
      header="Stop query execution"
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              {stoppable || pending ? 'Cancel' : 'Close'}
            </Button>
            <Button
              variant="primary"
              disabled={!pending && (!stoppable || failure?.kind === 'not-implemented')}
              loading={pending}
              loadingText="Requesting stop"
              onClick={handleConfirm}
            >
              {pending ? 'Requesting stop' : 'Stop query execution'}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box variant="p">
          Stop query execution <ValueText kind="name" value={id} /> in the local emulator? It can still finish before
          the request takes effect.
        </Box>
        {failure && <StopRefusal failure={failure} />}
        {!stoppable && !pending && <NothingToStop state={state} />}
      </SpaceBetween>
    </AreaModal>
  );
}
