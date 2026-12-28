import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { refusalMessage, type RequestFailure } from '../../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../../components/emulator-line';
import {
  CodeAndMessage,
  ReadFailure,
  readFailureState,
  type ReadFailureState,
} from '../../../../components/failure-states';

/** Shown with a failed read that followed an accepted write. */
const ACCEPTED = 'The request was accepted. Refresh to see the latest state.';

function failedRead(failure: RequestFailure, connection: AreaConnection, item: string): ReadFailureState {
  const state = readFailureState(failure, connection, item);
  switch (failure.kind) {
    case 'not-implemented':
      return { ...state, first: `${failure.operation} — Not implemented by the emulator`, detail: undefined };
    case 'access-denied':
      return { ...state, first: `${failure.operation} was refused.`, detail: failure.message };
    case 'other':
      // The emulator did answer, so its reason counts more than the state of the connection.
      return {
        ...state,
        type: 'error',
        first: `Could not load ${item}.`,
        detail: <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />,
      };
    case 'engine-did-not-answer':
      return state.recovery ? state : { ...state, detail: 'Start the EmuForge engine, then retry.' };
    case 'emulator-did-not-answer':
      return state.recovery
        ? state
        : { ...state, detail: `Check the emulator, then retry.${failure.message ? ` ${failure.message}` : ''}` };
  }
}

interface FailedReadProps {
  failure: RequestFailure;
  connection: AreaConnection;
  /** What could not be read, as in "Could not load {item}." */
  item: string;
  onRetry: () => void;
}

/** A failed read in the place of its data. An operation the emulator does not implement has no Retry. */
export function FirehoseReadFailure({
  failure,
  connection,
  item,
  onRetry,
  accepted = false,
}: FailedReadProps & {
  /** A write was accepted and has not been read back since. */
  accepted?: boolean;
}) {
  const state = failedRead(failure, connection, item);
  if (failure.kind === 'not-implemented') {
    return (
      <Box textAlign="center" color="inherit" nativeAttributes={{ role: 'status' }}>
        <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
        {accepted && (
          <Box variant="p" color="inherit">
            {ACCEPTED}
          </Box>
        )}
      </Box>
    );
  }
  return (
    <div role="alert">
      <ReadFailure state={state} onRetry={onRetry} guidance={accepted ? ACCEPTED : undefined} />
    </div>
  );
}

/** A failed read of one row, in the cell of what it would have told. The name stays in a cell of its own. */
export function RowReadFailure({
  name,
  failure,
  connection,
  onRetry,
}: Omit<FailedReadProps, 'item'> & { name: string }) {
  const { type, first, detail } = failedRead(failure, connection, 'delivery stream');
  return (
    <SpaceBetween size="xxs">
      <StatusIndicator type={type}>{first}</StatusIndicator>
      {detail !== undefined && <Box color="text-body-secondary">{detail}</Box>}
      {failure.kind !== 'not-implemented' && (
        <Button variant="inline-link" ariaLabel={`Retry ${name}`} onClick={onRetry}>
          Retry
        </Button>
      )}
    </SpaceBetween>
  );
}
