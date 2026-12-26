import Box from '@cloudscape-design/components/box';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { CodeAndMessage, ReadFailure, readFailureState } from '../../../components/failure-states';

/** A failed EKS read in the place of its data, naming the operation. An operation answered 501 has no Retry. */
export function EksReadFailure({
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

  let { first, detail } = state;
  switch (failure.kind) {
    case 'engine-did-not-answer':
      first = 'The engine is not answering. Start the engine and retry.';
      detail = `${failure.operation} failed.`;
      break;
    case 'emulator-did-not-answer':
      first = 'The emulator is not answering. Check the emulator and retry.';
      detail = `${failure.operation} failed.${failure.message ? ` ${failure.message}` : ''}`;
      break;
    case 'other':
      first = `${failure.operation} failed.`;
      detail = <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />;
      break;
  }

  return (
    <div role="alert">
      <ReadFailure state={{ ...state, first, detail }} onRetry={onRetry} />
    </div>
  );
}
