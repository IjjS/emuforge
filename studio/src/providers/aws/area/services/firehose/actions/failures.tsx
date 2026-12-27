import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { ReactNode } from 'react';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import { DialogRefusal } from '../../../components/dialog-refusal';
import type { AreaConnection } from '../../../components/emulator-line';
import { CodeAndMessage, ReadFailure, readFailureState } from '../../../components/failure-states';
import { unavailableReason } from './unavailable-reason';

const ACCEPTED = 'The request was accepted. Refresh to see the latest state.';

/** After a lost answer, when sending again does no harm. */
const CHECK_STATE = 'The request may have been accepted. Refresh to check before you retry.';

function writeFailureWords(failure: RequestFailure, lost: string): { title: string; detail: ReactNode } {
  switch (failure.kind) {
    case 'not-implemented':
      return { title: unavailableReason(failure) ?? '', detail: undefined };
    case 'access-denied':
      return { title: `${failure.operation} was refused.`, detail: failure.message };
    case 'other':
      return {
        title: `${failure.operation} was refused.`,
        detail: <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />,
      };
    case 'emulator-did-not-answer':
      return { title: 'The emulator did not answer.', detail: `Check the emulator. ${lost} ${failure.message}`.trim() };
    case 'engine-did-not-answer':
      return { title: 'The EmuForge engine did not answer.', detail: `Start the EmuForge engine. ${lost}` };
  }
}

/** Why a dialog's write failed, which takes focus. `lost` says what to do when no answer came. */
export function WriteFailure({ failure, lost = CHECK_STATE }: { failure: RequestFailure; lost?: string | undefined }) {
  const { title, detail } = writeFailureWords(failure, lost);
  return (
    <DialogRefusal occurrence={failure}>
      <Alert type={failure.kind === 'not-implemented' ? 'info' : 'error'} header={title}>
        {detail}
      </Alert>
    </DialogRefusal>
  );
}

/** A failed read of the tags in their place. An operation the emulator does not implement has no Retry. */
export function TagsReadFailure({
  failure,
  connection,
  accepted,
  onRetry,
}: {
  failure: RequestFailure;
  connection: AreaConnection;
  /** A change of the tags was accepted and has not been read back since. */
  accepted: boolean;
  onRetry: () => void;
}) {
  const guidance = accepted ? ACCEPTED : undefined;
  const state = readFailureState(failure, connection, 'tags');
  switch (failure.kind) {
    case 'not-implemented':
      return (
        <Box textAlign="center" color="inherit" nativeAttributes={{ role: 'status' }}>
          <StatusIndicator type="info">{unavailableReason(failure)}</StatusIndicator>
          {guidance !== undefined && (
            <Box variant="p" color="inherit">
              {guidance}
            </Box>
          )}
        </Box>
      );
    case 'access-denied':
      state.first = `${failure.operation} was refused.`;
      state.detail = failure.message;
      break;
    case 'other':
      // The emulator did answer, so its reason counts more than the state of the connection.
      state.type = 'error';
      state.first = 'Could not load tags.';
      state.detail = <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />;
      state.recovery = false;
      break;
    case 'engine-did-not-answer':
      if (!state.recovery) state.detail = 'Start the EmuForge engine, then retry.';
      break;
    case 'emulator-did-not-answer':
      if (!state.recovery) state.detail = `Check the emulator, then retry. ${failure.message}`.trim();
      break;
  }
  return (
    <div role="alert">
      <ReadFailure state={state} onRetry={onRetry} guidance={guidance} />
    </div>
  );
}
