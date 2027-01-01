import Box from '@cloudscape-design/components/box';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import { CodeAndMessage, ReadFailure, readFailureState } from '../../../components/failure-states';
import { useAthenaPage } from './visit';

interface AthenaReadFailureProps {
  failure: RequestFailure;
  /** What was read, as in "Could not load {things}." */
  things: string;
  onRetry: () => void;
}

/** A failed read in the place of its data. An operation the emulator does not implement has no Retry. */
export function AthenaReadFailure({ failure, things, onRetry }: AthenaReadFailureProps) {
  const { connection } = useAthenaPage();
  const state = readFailureState(failure, connection, things);
  if (failure.kind === 'not-implemented') {
    return (
      <Box textAlign="center" color="inherit">
        <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
        <Box variant="p" color="inherit">
          {state.detail}
        </Box>
      </Box>
    );
  }
  const title = `Could not load ${things}.`;
  let shown = state;
  if (failure.kind === 'other' && !state.recovery) {
    const detail = <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />;
    shown = { ...state, first: title, firstText: title, detail };
  } else if (state.detail === undefined) {
    shown = { ...state, detail: title };
  }
  return <ReadFailure state={shown} onRetry={onRetry} />;
}
