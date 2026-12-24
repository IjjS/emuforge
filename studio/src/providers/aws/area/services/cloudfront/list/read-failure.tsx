import Box from '@cloudscape-design/components/box';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { CodeAndMessage, ReadFailure, readFailureState } from '../../../components/failure-states';

export function CloudFrontReadFailure({
  failure,
  connection,
  resource,
  onRetry,
}: {
  failure: RequestFailure;
  connection: AreaConnection;
  resource: string;
  onRetry: () => void;
}) {
  const state = readFailureState(failure, connection, resource);
  if (failure.kind === 'not-implemented') {
    return (
      <Box textAlign="center" nativeAttributes={{ role: 'status' }}>
        <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
        <Box variant="p">{state.detail}</Box>
      </Box>
    );
  }

  let { first, detail, recovery } = state;
  switch (failure.kind) {
    case 'engine-did-not-answer':
      first = 'The EmuForge engine did not answer.';
      detail = 'Reconnect to the engine and retry.';
      recovery = true;
      break;
    case 'emulator-did-not-answer':
      first = 'The emulator did not answer.';
      detail = <>Start the local emulator and retry. {failure.message}</>;
      recovery = true;
      break;
    case 'other':
      first = `Could not load ${resource}.`;
      detail = <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />;
      break;
  }

  return (
    <div role="alert">
      <ReadFailure state={{ ...state, first, detail, recovery }} onRetry={onRetry} />
    </div>
  );
}
